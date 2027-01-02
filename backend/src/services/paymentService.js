const db = require("../models");
const { feeInstruction } = require("../utils/feeSettlement");
const { hostedFormKey } = require("../config/production");
const Payment = db.Payment;
const SBIChecksum = require("../utils/encryptor");
const { randomBytes } = require("crypto");
const { Op } = require("sequelize");
const logger = require("../utils/logger");
const { logEncrypt, logDecrypt } = require("../utils/sbiCryptoLog");
const { PROGRAMME_FEES } = require("../validators/paymentValidator");
const testMode = require("../utils/partnerTestMode");
const aes = new SBIChecksum();


// SBI status words and descriptions (incl. the clearance stages of a SUCCESS payment): utils/sbiStatus.js.
const { mapBankStatus, isKnownStatus, clearanceOf, STATUS_MAP } = require("../utils/sbiStatus");
// Orders that are closed without money: only a later SUCCESS or REFUNDED from SBI changes them.
const CLOSED_STATUSES = ["FAILED", "CANCELLED", "EXPIRED"];

function parseFeeGst(totalFeeGst) {
  const [serviceChargeRaw, gstRaw] = String(totalFeeGst || "").split("^");
  const serviceChargePaid = serviceChargeRaw && serviceChargeRaw !== "NA" ? serviceChargeRaw : "0.00";
  const gstPaid = gstRaw && gstRaw !== "NA" ? gstRaw : "0.00";
  const totalChargesPaid = (
    (Number.parseFloat(serviceChargePaid) || 0) +
    (Number.parseFloat(gstPaid) || 0)
  ).toFixed(2);

  return {
    serviceChargePaid,
    gstPaid,
    totalChargesPaid
  };
}

function deriveSbiReturnUrl(returnUrl, outcome) {
  const url = new URL(returnUrl);
  if (!url.pathname.endsWith("/return")) {
    throw new Error("RETURN_URL must end with /return");
  }
  url.pathname = `${url.pathname.slice(0, -"/return".length)}/${outcome}`;
  url.search = "";
  url.hash = "";
  return url.toString();
}

function parseSbiBrowserResponse(decrypted) {
  const parts = String(decrypted || "").split("|");
  const statusCandidates = Object.keys(STATUS_MAP);
  const statusIndex = parts.findIndex((part) => statusCandidates.includes(String(part || "").toUpperCase()));

  // Recognised by position, not by the status word, so a status SBI adds later is still read (and kept PENDING)
  // instead of the whole reply being rejected.
  if (
    parts.length >= 16 &&
    parts[4] === "INR" &&
    /^JNTUGV[a-z0-9]{1,64}$/i.test(parts[6] || "") &&
    !/^JNTUGV/i.test(parts[0] || "")
  ) {
    return {
      format: "DOUBLE_VERIFICATION",
      // SBIePay packet: Merchant ID|ATRN|Status|Country|Currency|Other Details|
      // Merchant Order No|Amount|Status Description|Bank Code|Bank Ref No|
      // Transaction Date|Pay Mode|CIN|Merchant ID|Total Fee GST|Ref1..Ref10
      merchantId: parts[0],
      atrn: parts[1],
      status: parts[2],
      country: parts[3],
      currency: parts[4],
      customerName: parts[5],
      merchantTxnId: parts[6],
      amount: parts[7],
      statusDescription: parts[8],
      bankCode: parts[9],
      bankReferenceNumber: parts[10],
      transactionDate: parts[11],
      payMode: parts[12],
      cin: parts[13],
      responseMerchantId: parts[14],
      totalFeeGst: parts[15],
      ...parseFeeGst(parts[15]),
      rawParts: parts
    };
  }

  if (statusIndex === 2) {
    return {
      format: "MERCHANT_ORDER_FIRST",
      merchantTxnId: parts[0],
      atrn: parts[1],
      status: parts[2],
      amount: parts[3],
      currency: parts[4],
      payMode: parts[5],
      customerName: parts[6],
      statusDescription: parts[7],
      bankCode: parts[8],
      bankReferenceNumber: parts[9],
      transactionDate: parts[10],
      country: parts[11],
      responseCode: parts[12],
      merchantId: parts[13],
      totalFeeGst: parts[14],
      ...parseFeeGst(parts[14]),
      rawParts: parts
    };
  }

  if (statusIndex === 0) {
    return {
      format: "STATUS_FIRST",
      status: parts[0],
      merchantId: parts[1],
      merchantTxnId: parts[2],
      sbiePayRefId: parts[3],
      amount: parts[4],
      currency: parts[5],
      customerName: parts[6],
      bankCode: parts[7],
      bankReferenceNumber: parts[8],
      transactionDate: parts[9],
      country: parts[10],
      responseCode: parts[11],
      totalFeeGst: parts[12],
      ...parseFeeGst(parts[12]),
      rawParts: parts
    };
  }

  return {
    format: "UNKNOWN",
    status: statusIndex >= 0 ? parts[statusIndex] : "PENDING",
    merchantTxnId: parts[0],
    amount: parts[3] || parts[4],
    rawParts: parts
  };
}

function normalizeGatewayPayload(payload = {}) {
  const charges = parseFeeGst(payload.totalFeeGst);
  const bankReferenceNumber =
    payload.bankReferenceNumber ||
    payload.bankTxnId ||
    payload.sbiePayRefId ||
    payload.atrn ||
    payload.paymentRefNumber ||
    "N/A";

  return {
    ...payload,
    status: String(payload.status || payload.orderStatus || "PENDING").toUpperCase(),
    amount: payload.amount || payload.orderAmount,
    bankTxnId: payload.bankTxnId || bankReferenceNumber,
    bankReferenceNumber,
    atrn: payload.atrn || payload.sbiePayRefId || payload.paymentRefNumber,
    transactionNumber: payload.transactionNumber || payload.merchantTxnId,
    paymentId: payload.paymentId || payload.transaction_id,
    serviceChargePaid: payload.serviceChargePaid || charges.serviceChargePaid,
    gstPaid: payload.gstPaid || charges.gstPaid,
    totalChargesPaid: payload.totalChargesPaid || charges.totalChargesPaid
  };
}

async function buildReturnPayload(decrypted, encryptedPayload) {
  const parsed = parseSbiBrowserResponse(decrypted);


  return {
    orderInfo: {
      orderStatus: parsed.status,
      orderRefNumber: parsed.merchantTxnId,
      orderAmount: parsed.amount
    },
    paymentInfo: {
      // ATRN (SBI ePay transaction reference) is the payment's verification number; the bank reference is the payer bank's own.
      paymentRefNumber: parsed.atrn || parsed.sbiePayRefId || parsed.bankReferenceNumber,
      orderAmount: parsed.amount
    },
    parsed,
    rawDecrypted: decrypted
  };
}

// SBI AggregatorHostedListener form for an order. Everything SBI needs (amount, return URLs, order no.,
// paymode…) travels only inside the encrypted EncryptTrans string; the form carries just
// EncryptTrans, MultiAccountInstructionDtls (unless SBI_SEND_MULTI_ACCOUNT=false) and merchIdVal.
function buildGatewayForm(order) {
  const merchantTxnId = order.merchantTxnId;
  const amount = String(Number(order.amount));
  const feeSplit = feeInstruction({ payment_category: order.payment_category, course: order.course, amount });

  const merchantId = process.env.SBI_MERCHANT_ID;
  const aggregatorId = process.env.SBI_AGGREGATOR_ID || "SBIEPAY";
  const operatingMode = process.env.SBI_OPERATING_MODE || "DOM";
  const merchantCountry = process.env.SBI_MERCHANT_COUNTRY || "IN";
  const merchantCurrency = process.env.SBI_MERCHANT_CURRENCY || "INR";
  const otherDetail = order.student_name || "NA";

  // SBI sends encrypted browser responses to these URLs. Route through the backend
  // first so we can decrypt, verify, and then redirect to the correct page.
  const returnUrl = process.env.RETURN_URL;
  const successUrl = deriveSbiReturnUrl(returnUrl, "success");
  const failUrl = deriveSbiReturnUrl(returnUrl, "failure");

  const merchantCustomerId = process.env.SBI_MERCHANT_CUSTOMER_ID || "2";
  const paymode = process.env.SBI_PAYMODE || "NB";
  const accessMedium = process.env.SBI_ACCESS_MEDIUM || "ONLINE";
  const transactionSource = process.env.SBI_TRANSACTION_SOURCE || "ONLINE";

  // Pipe-separated request string in the order of the bank's sample code (14 fields).
  const singleRequest = `${merchantId}|${operatingMode}|${merchantCountry}|${merchantCurrency}|${amount}|${otherDetail}|${successUrl}|${failUrl}|${aggregatorId}|${merchantTxnId}|${merchantCustomerId}|${paymode}|${accessMedium}|${transactionSource}`;
  // AES-128-CBC exactly as in the bank-supplied SBIChecksum sample (see utils/encryptor.js)
  const encryptionKey = hostedFormKey();
  const decryptFn = (c, k) => aes.decrypt(c, k);
  const encryptTrans = aes.encrypt(singleRequest, encryptionKey);
  logEncrypt({ merchantTxnId, field: "EncryptTrans", plaintext: singleRequest, ciphertext: encryptTrans, key: encryptionKey, decryptFn, maskIndexes: [5] });

  // SBI_SEND_MULTI_ACCOUNT=false omits MultiAccountInstructionDtls; SBI then settles to the primary account.
  const sendMultiAccount = process.env.SBI_SEND_MULTI_ACCOUNT !== "false";
  const fields = { EncryptTrans: encryptTrans, merchIdVal: merchantId };
  if (sendMultiAccount) {
    fields.MultiAccountInstructionDtls = aes.encrypt(feeSplit, encryptionKey);
    logEncrypt({ merchantTxnId, field: "MultiAccountInstructionDtls", plaintext: feeSplit, ciphertext: fields.MultiAccountInstructionDtls, key: encryptionKey, decryptFn });
  }

  return {
    action: "https://epay.sbi.bank.in/secure/AggregatorHostedListener",
    method: "POST",
    merchantTxnId,
    fields: sendMultiAccount
      ? { EncryptTrans: fields.EncryptTrans, MultiAccountInstructionDtls: fields.MultiAccountInstructionDtls, merchIdVal: merchantId }
      : fields,
  };
}

// Save the order and its category detail row. `partner` is set for orders started by a partner portal.
async function createOrder(data, partner) {
  // Fails early (FEE_SETTLEMENT_UNAVAILABLE) when the fee's settlement account is not configured.
  feeInstruction(data);
  const merchantTxnId = "JNTUGV" + randomBytes(12).toString("hex");

  await db.sequelize.transaction(async transaction => {
    const payment = await Payment.create({
      merchantTxnId,
      student_roll: data.student_roll,
      student_name: data.student_name,
      father_name: data.father_name,
      study_status: data.study_status,
      email: data.email,
      mobile: data.mobile,
      current_year: data.year,
      semester: data.semester,
      college_code: data.college_code,
      college_name: data.college_name,
      branch_code: data.branch_code,
      branch_name: data.branch_name,
      course: data.course,
      payment_type: data.payment_type,
      payment_category: data.payment_category,
      remarks: data.remarks ? String(data.remarks).slice(0, 255) : null,
      is_test: Boolean(partner) && data.is_test === true, // only partner orders can be tests
      amount: data.amount,
      status: "INITIATED",
      partner_id: partner ? partner.id : null,
      partner_ref: partner ? partner.ref : null,
      partner_return_url: partner ? partner.returnUrl : null,
    }, { transaction });

    if (data.payment_category === "PHD_FEE") {
      await db.PhdFeeDetail.create({
        paymentId: payment.transaction_id,
        department: data.department,
        fee_type: data.fee_type, // TUITION, ADMISSION etc
        description: data.remarks
      }, { transaction });
    } else if (data.payment_category === "CERTIFICATE") {
      await db.CertificateFeeDetail.create({
        paymentId: payment.transaction_id,
        certificate_type: data.payment_subtype,
        college_code: data.college_code,
        college_name: data.college_name,
        approval_letter_ref: data.approval_letter_ref,
        description: data.remarks
      }, { transaction });
    } else if (data.payment_category === "ADMISSION") {
      await db.AdmissionFeeDetail.create({
        paymentId: payment.transaction_id,
        admission_ref: data.student_roll,
        course: data.course,
        branch: data.branch,
        category: data.category,
        gender: data.gender,
        dob: data.dob,
        aadhar: data.aadhar,
        address: data.address,
        description: data.remarks
      }, { transaction });
    } else if (data.payment_category === "AFFILIATION") {
      await db.AffiliationFeeDetail.create({
        paymentId: payment.transaction_id,
        college_code: data.student_roll, // In affiliation form, 'student_roll' holds 'code'
        college_name: data.student_name, // 'student_name' holds 'collegeName'
        affiliation_type: data.payment_subtype,
        description: data.remarks
      }, { transaction });
    }
  });

  return merchantTxnId;
}

// Order from this portal's own forms: save it and return the SBI form for the browser to post.
exports.initiate = async (data) => {
  try {
    const merchantTxnId = await createOrder(data, null);
    return buildGatewayForm({ ...data, merchantTxnId });
  } catch (error) {
    logger.error("payment.hosted_form.failed", { errorName: error.name, errorCode: error.code });
    throw error;
  }
};

// Order from a partner portal (signed server-to-server request). A certificate already paid for under the
// same partner_ref is not charged again. The student's browser is sent to checkout_url on this portal.
exports.initiatePartner = async (data, partner) => {
  const paid = await Payment.findOne({
    // A Rs.1-10 test payment does not count as paying the application.
    where: { partner_id: partner.id, partner_ref: partner.ref, status: "SUCCESS", is_test: false,
      [Op.or]: [{ remarks: null }, { remarks: { [Op.notLike]: "[TEST%" } }] },
    attributes: ["merchantTxnId"],
  });
  if (paid) {
    const error = new Error("This application has already been paid for.");
    error.code = "ALREADY_PAID";
    error.merchantTxnId = paid.merchantTxnId;
    throw error;
  }
  const merchantTxnId = await createOrder(data, partner);
  // A new request for the same application replaces its earlier unpaid links, so only one can be paid.
  const [superseded] = await Payment.update({ status: "CANCELLED" }, {
    where: { partner_id: partner.id, partner_ref: partner.ref, status: "INITIATED", merchantTxnId: { [Op.ne]: merchantTxnId } },
  });
  if (superseded) logger.info("partner.payment.superseded", { partner: partner.id, count: superseded });
  return { merchantTxnId };
};

// The student pressed "Cancel" on the payment page (before or instead of paying at SBI).
// If SBI already has the order (paid in another tab, say), SBI's status wins; otherwise it is CANCELLED.
// A later SUCCESS from SBI still overrides CANCELLED, so cancelling can never lose a payment.
exports.cancelOrder = async merchantTxnId => {
  const order = await exports.getPartnerOrder(merchantTxnId);
  if (!order || !order.partner_id) return null;
  if (order.status !== "INITIATED") return order;
  try {
    const checked = await exports.verifyTransactionWithBank(merchantTxnId);
    if (checked && checked.status !== "INITIATED") return exports.getPartnerOrder(merchantTxnId);
  } catch (err) {
    logger.warn("payment.cancel.bank_check_failed", { errorName: err.name });
  }
  await Payment.update({ status: "CANCELLED" }, { where: { merchantTxnId, status: "INITIATED" } });
  logger.info("payment.cancelled", { partner: order.partner_id });
  return exports.getPartnerOrder(merchantTxnId);
};

// Payment page for a partner order: the SBI form plus what the student is paying for.
exports.checkout = async merchantTxnId => {
  const order = await Payment.findOne({ where: { merchantTxnId }, raw: true });
  if (!order || !order.partner_id) return null;
  const summary = {
    merchantTxnId,
    status: order.status,
    amount: order.amount,
    student_name: order.student_name,
    student_roll: order.student_roll,
    course: order.course,
    payment_category: order.payment_category,
    payment_type: order.payment_type,
    remarks: order.remarks,
    partner_id: order.partner_id,
    partner_ref: order.partner_ref,
  };
  if (order.payment_category === "CERTIFICATE") {
    const detail = await db.CertificateFeeDetail.findOne({ where: { paymentId: order.transaction_id }, attributes: ["certificate_type"], raw: true });
    summary.certificate_type = detail?.certificate_type || null;
  }
  if (order.payment_category === "PROGRAMME") {
    const programme = PROGRAMME_FEES[order.course];
    summary.programme_name = programme?.name || order.course;
    summary.fee_name = programme?.fees[order.payment_type]?.name || order.payment_type;
  }
  if (order.payment_category === "SPECIAL_SUPPLEMENTARY") {
    summary.programme_name = order.course;
    summary.fee_name = "Special supplementary examination fee";
  }
  if (order.status !== "INITIATED") return { summary, gateway: null };
  return { summary, gateway: buildGatewayForm(order) };
};

// Partner fields of an order, used to send the student back with a signed result.
exports.getPartnerOrder = merchantTxnId => Payment.findOne({
  where: { merchantTxnId },
  attributes: ["merchantTxnId", "partner_id", "partner_ref", "partner_return_url", "amount", "status", "bankTxnId", "payment_mode", "gateway_response", "remarks", "is_test", "updatedAt"],
  raw: true,
});

exports.callback = async (body) => {
  let callbackBody = body || {};

  const encryptedFinalResponse =
    callbackBody.encryptedPaymentFinalResponse ||
    callbackBody.EncryptedData ||
    callbackBody.encryptedData ||
    callbackBody.encData ||
    callbackBody.EncData ||
    callbackBody.encryptedResponse;
  const plainFinalResponse =
    callbackBody.Response ||
    callbackBody.response ||
    callbackBody.paymentResponse ||
    callbackBody.PaymentResponse;

  if (!callbackBody.merchantTxnId && (encryptedFinalResponse || plainFinalResponse)) {
    const decodedPayload = encryptedFinalResponse
      ? await exports.decodeReturnPayload(encryptedFinalResponse)
      : await exports.parseReturnPayload(plainFinalResponse);

    if (decodedPayload && decodedPayload.orderInfo) {
      const parsed = decodedPayload.parsed || {};
      callbackBody = normalizeGatewayPayload({
        merchantTxnId: decodedPayload.orderInfo.orderRefNumber,
        amount: decodedPayload.orderInfo.orderAmount,
        status: decodedPayload.orderInfo.orderStatus,
        bankTxnId: decodedPayload.paymentInfo ? decodedPayload.paymentInfo.paymentRefNumber : undefined,
        merchantId: parsed.merchantId,
        atrn: parsed.atrn,
        sbiePayRefId: parsed.sbiePayRefId,
        currency: parsed.currency,
        payMode: parsed.payMode,
        customerName: parsed.customerName,
        statusDescription: parsed.statusDescription,
        bankCode: parsed.bankCode,
        bankReferenceNumber: parsed.bankReferenceNumber,
        transactionDate: parsed.transactionDate,
        country: parsed.country,
        responseCode: parsed.responseCode,
        totalFeeGst: parsed.totalFeeGst,
        rawResponse: decodedPayload.rawDecrypted
      });
    }
  }

  const id = callbackBody.merchantTxnId;
  if (typeof id !== "string" || !/^JNTUGV[a-z0-9]{1,64}$/i.test(id)) return null;
  return exports.verifyTransactionWithBank(id);
};

exports.getStatus = merchantTxnId => Payment.findOne({
  where: { merchantTxnId },
  attributes: ["merchantTxnId", "status", "amount", "payment_category", "createdAt", "bankTxnId", "payment_mode"],
  raw: true
});

// Fee-detail table and the columns a receipt may show. Aadhaar, DOB and address are never returned.
const RECEIPT_DETAILS = {
  UNIVERSITY_EXAMINATION: ["ExamFeeDetail", ["exam_type", "year", "semester", "description"]],
  CERTIFICATE: ["CertificateFeeDetail", ["certificate_type", "college_code", "college_name", "approval_letter_ref", "purpose", "description"]],
  PHD_FEE: ["PhdFeeDetail", ["department", "fee_type", "description"]],
  ADMISSION: ["AdmissionFeeDetail", ["admission_ref", "course", "branch", "category", "description"]],
  AFFILIATION: ["AffiliationFeeDetail", ["college_code", "college_name", "affiliation_type", "description"]],
};

/** Everything the payment receipt shows. Only served to the browser holding the order's receipt cookie. */
exports.getReceipt = async merchantTxnId => {
  const payment = await Payment.findOne({
    where: { merchantTxnId },
    attributes: ["transaction_id", "merchantTxnId", "status", "amount", "currency", "payment_category", "payment_type",
      "student_roll", "student_name", "email", "mobile", "course", "current_year", "semester", "college_code",
      "college_name", "branch_name", "bankTxnId", "payment_mode", "gateway_response", "remarks", "is_test", "createdAt", "updatedAt"],
    raw: true,
  });
  if (!payment) return null;
  const { transaction_id: paymentId, gateway_response: gatewayResponse, ...receipt } = payment;

  let bank = null;
  try { bank = gatewayResponse ? JSON.parse(gatewayResponse) : null; } catch { bank = null; }
  receipt.bank = bank?.source === "SBI_STATUS_QUERY" ? bank : null;
  // Test payments: the receipt says so, with the real fee the Rs.1-10 stood in for.
  receipt.is_test = testMode.isTest(payment);
  receipt.test_fee = receipt.is_test ? testMode.testFeeOf(payment.remarks) : null;

  const [modelName, fields] = RECEIPT_DETAILS[payment.payment_category] || [];
  receipt.detail = modelName && db[modelName]
    ? await db[modelName].findOne({ where: { paymentId }, attributes: fields, raw: true })
    : null;
  return receipt;
};

// SBIePay double verification for the Aggregator Hosted integration
// (docs/bank/double-verification-response-string.txt):
//   POST queryRequest=ATRN(optional)|MerchantID|MerchantOrderNo|Amount, aggregatorId, merchantId
// The reply is a plain pipe-separated packet:
//   MerchantID|ATRN|Status|Country|Currency|Name|OrderNo|Amount|Description|BankCode|BankRef|Date|PayMode|CIN|MerchantID|FeeGST|Ref1..Ref10
const STATUS_QUERY_URL = "https://epay.sbi.bank.in/payagg/statusQuery/getStatusQuery";

exports.queryBankStatus = async (merchantTxnId, amount) => {
  const merchantId = process.env.SBI_MERCHANT_ID;
  const body = new URLSearchParams({
    queryRequest: `|${merchantId}|${merchantTxnId}|${Number(amount).toFixed(2)}`,
    aggregatorId: process.env.SBI_AGGREGATOR_ID || "SBIEPAY",
    merchantId,
  });
  const ask = () => fetch(process.env.SBI_STATUS_QUERY_URL || STATUS_QUERY_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
    signal: AbortSignal.timeout(20000),
  });
  let response;
  try {
    response = await ask();
  } catch (error) {
    // fetch throws a TypeError when the connection fails (reset, DNS, TLS): try once more after a short pause.
    if (error.name !== "TypeError") throw error;
    logger.warn("payment.bank_query.retry", { errorName: error.name, cause: error.cause?.code || error.cause?.name || null });
    await new Promise(r => setTimeout(r, exports._retryPauseMs));
    try {
      response = await ask();
    } catch (again) {
      const unreachable = new Error("SBI status service unreachable");
      unreachable.code = "SBI_UNREACHABLE";
      unreachable.cause = again;
      throw unreachable;
    }
  }
  if (!response.ok) throw new Error(`SBI status query returned HTTP ${response.status}`);
  const text = (await response.text()).trim();
  const parts = text.split("|");
  // SBI has no record of the order: the payer never reached (or never submitted) the SBI page.
  if (parts.length >= 16 && parts[0] === merchantId && parts[6] === merchantTxnId &&
      /^no records? found$/i.test(String(parts[2]).trim()) && clean(parts[1]) === null) {
    return { orderRefNumber: merchantTxnId, notFound: true };
  }
  const packet = parseSbiBrowserResponse(text);
  if (!packet || packet.format !== "DOUBLE_VERIFICATION") throw new Error("Unrecognised SBI status query response");
  return {
    orderRefNumber: packet.merchantTxnId,
    orderAmount: packet.amount,
    currency: packet.currency,
    merchantId: packet.merchantId,
    orderStatus: packet.status,
    bankReference: clean(packet.atrn),
    payMode: clean(packet.payMode),
    // Stored on the order for the receipt. The payer name in the packet is deliberately left out.
    details: {
      source: "SBI_STATUS_QUERY",
      sbiReference: clean(packet.atrn),
      bankStatus: clean(packet.status),
      statusDescription: clean(packet.statusDescription),
      payMode: clean(packet.payMode),
      bankCode: clean(packet.bankCode),
      bankReferenceNumber: clean(packet.bankReferenceNumber),
      transactionDate: clean(packet.transactionDate),
      cin: clean(packet.cin),
      serviceCharge: packet.serviceChargePaid,
      gst: packet.gstPaid,
      totalCharges: packet.totalChargesPaid,
    },
  };
};

exports._retryPauseMs = 1500;

function clean(value) {
  const text = String(value ?? "").trim();
  return text && text.toUpperCase() !== "NA" ? text.slice(0, 100) : null;
}

exports.verifyTransactionWithBank = async merchantTxnId => {
  const txn = await exports.getStatus(merchantTxnId);
  if (!txn) return null;
  const row = await exports.queryBankStatus(merchantTxnId, txn.amount);
  if (row?.notFound && row.orderRefNumber === merchantTxnId) {
    // Nothing at SBI: leave the order as it is (the sweep expires abandoned ones).
    return { ...txn, bankRecord: false };
  }
  const amount = String(row?.orderAmount ?? "");
  if (!row || row.orderRefNumber !== merchantTxnId || !/^\d+(\.\d{1,2})?$/.test(amount) ||
      Number(amount) !== Number(txn.amount) || row.currency !== "INR" ||
      (row.merchantId && String(row.merchantId) !== process.env.SBI_MERCHANT_ID)) {
    throw new Error("Bank inquiry did not confirm the original order");
  }
  const status = mapBankStatus(row.orderStatus);
  const description = row.details?.statusDescription || null;
  if (!isKnownStatus(row.orderStatus)) {
    logger.warn("payment.bank_status.unrecognised", { bankStatus: String(row.orderStatus ?? "").slice(0, 40), description });
  } else if (clearanceOf(status, description)?.key === "OTHER") {
    logger.warn("payment.bank_stage.unrecognised", { description });
  }
  const terminal = txn.status === "REFUNDED" ||
    (txn.status === "SUCCESS" && status !== "REFUNDED") ||
    (CLOSED_STATUSES.includes(txn.status) && !["SUCCESS", "REFUNDED"].includes(status));
  const bankDetails = row.details ? {
    bankTxnId: row.bankReference || txn.bankTxnId,
    payment_mode: row.payMode || txn.payment_mode,
    gateway_response: JSON.stringify({ ...row.details, verifiedAt: new Date().toISOString() }),
  } : {};
  if (!terminal && status !== txn.status) {
    const [changed] = await Payment.update({ status, ...bankDetails },
      { where: { merchantTxnId, status: txn.status } });
    if (!changed) throw new Error("Concurrent verification; retry inquiry");
  } else if (row.details && status === txn.status) {
    // Same status: refresh SBI's details, so a paid order's clearance stage moves on
    // (Payment In Clearing -> Payment Sighted -> Transaction Settled -> Transaction Paid Out).
    const before = await Payment.findOne({ where: { merchantTxnId }, attributes: ["gateway_response"], raw: true });
    let previous = null;
    try { previous = JSON.parse(before?.gateway_response || "null")?.statusDescription || null; } catch { previous = null; }
    await Payment.update(bankDetails, { where: { merchantTxnId, status: txn.status } });
    if (previous !== description) logger.info("payment.clearance.changed", { status, from: previous, to: description });
  }
  const payment = await exports.getStatus(merchantTxnId);
  logger.info("payment.bank_verification.completed", { status: payment?.status });
  return payment;
};

exports.decodeReturnPayload = async (encryptedPayload) => {
  try {
    const encryptionKey = hostedFormKey();

    let decrypted;
    try {
      decrypted = aes.decrypt(encryptedPayload, encryptionKey);
    } catch (error) {
      logDecrypt({ ciphertext: encryptedPayload, key: encryptionKey, error });
      throw error;
    }
    const payload = await buildReturnPayload(decrypted, encryptedPayload);
    logDecrypt({ ciphertext: encryptedPayload, key: encryptionKey, plaintext: decrypted, parsed: payload.parsed });
    return payload;
  } catch (error) {
    logger.warn("payment.return.decrypt.failed", { errorName: error.name, errorCode: error.code });
    return null;
  }
};

exports.parseReturnPayload = async (plainPayload) => {
  try {
    return await buildReturnPayload(plainPayload, null);
  } catch (error) {
    logger.warn("payment.return.parse.failed", { errorName: error.name, errorCode: error.code });
    return null;
  }
};
