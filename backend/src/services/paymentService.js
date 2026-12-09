const db = require("../models");
const { feeInstruction } = require("../utils/feeSettlement");
const { hostedFormKey } = require("../config/production");
const Payment = db.Payment;
const { SBIEPayClient } = require("epay_nodejs_sdk");
const SBIChecksum = require("../utils/encryptor");
const { randomBytes } = require("crypto");
const logger = require("../utils/logger");
const { logEncrypt, logDecrypt } = require("../utils/sbiCryptoLog");
const aes = new SBIChecksum();


const successStatuses = new Set(["SUCCESS", "PAID"]);
const failedStatuses = new Set(["FAIL", "FAILED", "ABORT", "ABORTED"]);

function mapBankStatus(status) {
  const normalized = String(status || "").toUpperCase();
  if (successStatuses.has(normalized)) return "SUCCESS";
  if (failedStatuses.has(normalized)) return "FAILED";
  if (normalized === "PENDING") return "PENDING";
  if (normalized === "REFUNDED") return "REFUNDED";
  return "PENDING";
}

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
  const statusCandidates = ["SUCCESS", "PAID", "FAIL", "FAILED", "PENDING", "ABORT", "ABORTED", "REFUNDED"];
  const statusIndex = parts.findIndex((part) => statusCandidates.includes(String(part || "").toUpperCase()));

  if (
    parts.length >= 16 &&
    statusIndex === 2 &&
    parts[4] === "INR" &&
    /^JNTUGV[a-z0-9]{1,64}$/i.test(parts[6] || "")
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
      paymentRefNumber: parsed.bankReferenceNumber || parsed.sbiePayRefId || parsed.atrn,
      orderAmount: parsed.amount
    },
    parsed,
    rawDecrypted: decrypted
  };
}

exports.initiate = async (data) => {
  const feeSplit = feeInstruction(data); //50|

  const merchantTxnId = "JNTUGV" + randomBytes(12).toString("hex");

  const returnUrl = process.env.RETURN_URL;

  try {

    const merchantId = process.env.SBI_MERCHANT_ID;
    const aggregatorId = process.env.SBI_AGGREGATOR_ID || "SBIEPAY";

    const operatingMode = process.env.SBI_OPERATING_MODE || "DOM";
    const merchantCountry = process.env.SBI_MERCHANT_COUNTRY || "IN";
    const merchantCurrency = process.env.SBI_MERCHANT_CURRENCY || "INR";
    const TotalDueAmount = String(data.amount);
    const Otherdetail = data.student_name || "NA";

    // SBI sends encrypted browser responses to these URLs. Route through the backend
    // first so we can decrypt, store, and then redirect to the correct client page.
    const successUrl = deriveSbiReturnUrl(returnUrl, "success");
    const failUrl = deriveSbiReturnUrl(returnUrl, "failure");

    const merchantOrderNo = merchantTxnId;
    const merchantCustomerId = process.env.SBI_MERCHANT_CUSTOMER_ID || "2";
    const paymode = process.env.SBI_PAYMODE || "NB";
    const accessMedium = process.env.SBI_ACCESS_MEDIUM || "ONLINE";
    const transactionSource = process.env.SBI_TRANSACTION_SOURCE || "ONLINE";

    // Build the pipe-separated singleRequest string as per Bank Shared Code
    const singleRequest = `${merchantId}|${operatingMode}|${merchantCountry}|${merchantCurrency}|${TotalDueAmount}|${Otherdetail}|${successUrl}|${failUrl}|${aggregatorId}|${merchantOrderNo}|${merchantCustomerId}|${paymode}|${accessMedium}|${transactionSource}`;
    // Multi-account settlement instruction built server-side: amount|INR|settlementCode
    const multiAccountsStr = feeSplit;
    // AES-128-CBC exactly as in the bank-supplied SBIChecksum sample (see utils/encryptor.js)
    const encryptionKey = hostedFormKey();
    const encryptTrans = aes.encrypt(singleRequest, encryptionKey);
    // SBI_SEND_MULTI_ACCOUNT=false omits MultiAccountInstructionDtls (as in the bank's own sample form);
    // SBI then settles to the merchant's primary account. Default: send it.
    const sendMultiAccount = process.env.SBI_SEND_MULTI_ACCOUNT !== "false";
    const decryptFn = (c, k) => aes.decrypt(c, k);
    logEncrypt({ merchantTxnId, field: "EncryptTrans", plaintext: singleRequest, ciphertext: encryptTrans, key: encryptionKey, decryptFn, maskIndexes: [5] });
    let encryptMAId = null;
    if (sendMultiAccount) {
      encryptMAId = aes.encrypt(multiAccountsStr, encryptionKey);
      logEncrypt({ merchantTxnId, field: "MultiAccountInstructionDtls", plaintext: multiAccountsStr, ciphertext: encryptMAId, key: encryptionKey, decryptFn });
    }

    const actionUrl = "https://epay.sbi.bank.in/secure/AggregatorHostedListener";


    await db.sequelize.transaction(async transaction => {
    /* Create Base Payment Record */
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
      amount: data.amount,
      status: "INITIATED"
    }, { transaction });

    /* Create Specific Fee Details based on Category/Type */
    if (data.payment_category === "UNIVERSITY_EXAMINATION") {
      await db.ExamFeeDetail.create({
        paymentId: payment.transaction_id,
        semester: data.semester,
        year: data.year,
        exam_type: data.payment_subtype, // REGULAR, SUPPLEMENTARY etc
        description: data.remarks
      }, { transaction });
    } else if (data.payment_category === "PHD_FEE") {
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
        admission_ref: data.student_roll, // "NEW_ADMISSION" or similar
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

    return {
      action: actionUrl,
      method: "POST",
      merchantTxnId,
      // SBI AggregatorHostedListener parameters: EncryptTrans, MultiAccountInstructionDtls
      // (unless SBI_SEND_MULTI_ACCOUNT=false) and merchIdVal. All request details (amount, return URLs,
      // order no., paymode, etc.) travel only inside the encrypted EncryptTrans string.
      fields: sendMultiAccount
        ? { EncryptTrans: encryptTrans, MultiAccountInstructionDtls: encryptMAId, merchIdVal: merchantId }
        : { EncryptTrans: encryptTrans, merchIdVal: merchantId }
    };

  } catch (error) {
    logger.error("payment.hosted_form.failed", {
      errorName: error.name,
      errorCode: error.code,
    });
    throw error;
  }
};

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
  attributes: ["merchantTxnId", "status", "amount", "payment_category", "createdAt", "bankTxnId"],
  raw: true
});

exports.verifyTransactionWithBank = async merchantTxnId => {
  const txn = await exports.getStatus(merchantTxnId);
  if (!txn) return null;
  const client = new SBIEPayClient({
    apiKey: process.env.SBI_MERCHANT_ID, apiSecret: process.env.SBI_MERCHANT_KEY,
    encryptionKey: hostedFormKey()
  }, "LIVE", false);
  const response = await client.order.transactionOrders({ orderRefNumber: merchantTxnId });
  const row = response?.status === 1 && Array.isArray(response.data)
    ? response.data.find(item => item.orderRefNumber === merchantTxnId) : null;
  const amount = String(row?.orderAmount ?? row?.paymentInfo?.orderAmount ?? "");
  if (!row || !/^\d+(\.\d{1,2})?$/.test(amount) || Number(amount) !== Number(txn.amount) ||
      (row.currency ?? row.orderCurrency ?? row.paymentInfo?.currency) !== "INR" ||
      (row.merchantId && String(row.merchantId) !== process.env.SBI_MERCHANT_ID)) {
    throw new Error("Bank inquiry did not confirm the original order");
  }
  const status = mapBankStatus(row.orderStatus);
  const terminal = txn.status === "REFUNDED" ||
    (txn.status === "SUCCESS" && status !== "REFUNDED") ||
    (txn.status === "FAILED" && status === "PENDING");
  if (!terminal && status !== txn.status) {
    const [changed] = await Payment.update({ status, bankTxnId: row.paymentInfo?.paymentRefNumber || txn.bankTxnId },
      { where: { merchantTxnId, status: txn.status } });
    if (!changed) throw new Error("Concurrent verification; retry inquiry");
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
