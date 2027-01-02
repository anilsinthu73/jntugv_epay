const paymentService = require("../services/paymentService");
const { issueReceipt, canReadReceipt } = require("../utils/receiptAccess");
const logger = require("../utils/logger");

const { PaymentInitiateSchema, PartnerInitiateSchema, PartnerFieldsSchema, PROGRAMME_FEES } = require("../validators/paymentValidator");
const {
  openPartnerRequest, verifyPartnerToken, sealForPartner, allowedReturnUrl, resultUrl, partnerConfig, publicJwks,
  PARTNER_ONLY_CATEGORIES,
} = require("../utils/partnerAuth");
const { issueCheckoutToken, readCheckoutToken } = require("../utils/checkoutToken");
const { openServices } = require("../config/services");
const testMode = require("../utils/partnerTestMode");
const { partnerResult } = require("../utils/partnerResult");

const { paymentCharges, paidAt, settlementOf } = require("../utils/charges");

// A partner's status call re-asks SBI about a paid order that is not paid out yet, at most once per order
// in this many minutes (PARTNER_SETTLEMENT_RECHECK_MINUTES, default 60), so partner polling never floods SBI.
const settlementRecheckMs = () => {
  const minutes = Number(process.env.PARTNER_SETTLEMENT_RECHECK_MINUTES);
  return (Number.isFinite(minutes) && minutes > 0 ? minutes : 60) * 60000;
};

function settlementDue(order) {
  const settlement = settlementOf(order);
  if (!settlement || settlement.paid_out) return false;
  const last = Date.parse(settlement.last_checked_at || order.updatedAt || 0);
  return !Number.isFinite(last) || Date.now() - last >= settlementRecheckMs();
}

// Partner status polls: SBI is asked about one order at most once per PARTNER_STATUS_BANK_CHECK_SECONDS (default 30).
// A poll that arrives while that order's check is running waits for the same answer; polls in between are answered
// from the database, which the sweep and SBI's own callbacks keep current. This keeps partner polling off SBI.
const bankChecks = new Map(); // merchantTxnId -> { at, running }
const bankCheckWindowMs = () => {
  const n = Number(process.env.PARTNER_STATUS_BANK_CHECK_SECONDS);
  return (Number.isFinite(n) && n >= 0 ? n : 30) * 1000;
};
/** Resolves true when SBI was asked (the order may have changed: read it again), false when the poll was answered from the database. */
function throttledBankCheck(id) {
  const now = Date.now(), windowMs = bankCheckWindowMs();
  const entry = bankChecks.get(id);
  if (entry?.running) return entry.running;
  if (entry && now - entry.at < windowMs) return Promise.resolve(false);
  if (bankChecks.size >= 5000) {
    for (const [key, value] of bankChecks) if (!value.running && now - value.at >= windowMs) bankChecks.delete(key);
  }
  const running = paymentService.verifyTransactionWithBank(id).then(() => true)
    .finally(() => bankChecks.set(id, { at: Date.now(), running: null }));
  bankChecks.set(id, { at: now, running });
  return running;
}
exports._bankChecks = bankChecks;

function bankReference(gatewayResponse) {
  try {
    const value = JSON.parse(gatewayResponse || "{}").bankReferenceNumber;
    return value && value !== "NA" ? String(value) : null;
  } catch {
    return null;
  }
}

const apiError = (res, status, code, error, extra = {}) => res.status(status).json({ error, code, ...extra });

// Partner authentication failures are answered in plain JSON (nothing to encrypt to an unverified sender).
function partnerAuthFailed(res, err) {
  if (err.name !== "PartnerAuthError") {
    logger.error("partner.auth.failed", { errorName: err.name });
    return apiError(res, 500, "PARTNER_AUTH_UNAVAILABLE", "Partner authentication is unavailable.");
  }
  logger.warn("partner.auth.rejected", { errorCode: err.code });
  return apiError(res, err.status || 401, err.code, err.message);
}

// Every reply to a verified partner is signed by this portal and encrypted to the partner (application/jose).
async function partnerReply(res, partner, status, body) {
  let jwe;
  try {
    jwe = await sealForPartner(partner, "response", { status, data: body });
  } catch (err) {
    logger.error("partner.reply.seal_failed", { errorName: err.name });
    return apiError(res, 500, "PARTNER_REPLY_UNAVAILABLE", "The reply could not be signed and encrypted.");
  }
  return res.status(status).type("application/jose").send(jwe);
}

exports.initiatePayment = async (req, res) => {
  // Signed server-to-server request from a partner portal (e.g. exams.jntugv.edu.in).
  if (req.get("X-Partner-Id")) return initiatePartnerPayment(req, res);
  try {
    const validatedData = PaymentInitiateSchema.parse(req.body);
    if (PARTNER_ONLY_CATEGORIES.includes(validatedData.payment_category)) {
      return apiError(res, 403, "PARTNER_ONLY", "This fee is paid through its own University portal, not this form.");
    }
    if (!openServices(req).includes(validatedData.payment_category)) {
      return apiError(res, 503, "SERVICE_DISABLED", "This payment service is not open yet.");
    }
    const data = await paymentService.initiate(validatedData);
    issueReceipt(res, data.merchantTxnId);
    logger.info("payment.gateway_redirect.prepared");
    res.json(data);
  } catch (err) {
    if (err.name === 'ZodError') {
      return res.status(400).json({ error: "Validation Error", code: "VALIDATION_ERROR", details: err.issues });
    }
    logger.error("payment.initiation.failed", { errorName: err.name, errorCode: err.code });
    if (err.code === "FEE_SETTLEMENT_UNAVAILABLE") return res.status(503).json({ error: err.message, code: "FEE_SETTLEMENT_UNAVAILABLE" });
    res.status(500).json({ error: "Failed to initiate payment", code: "INITIATION_FAILED" });
  }
};

async function initiatePartnerPayment(req, res) {
  let partner, fields, signKid;
  try {
    ({ partner, data: fields, signKid } = await openPartnerRequest(req));
  } catch (err) {
    return partnerAuthFailed(res, err);
  }
  const reply = (status, code, error, extra = {}) => {
    if (status >= 400) {
      // Field names and rule only, never the values sent.
      const fields = (extra.details || []).map(d => `${(d.path || []).join(".")}:${d.code || "invalid"}`).slice(0, 10);
      logger.warn("partner.payment.rejected", { partner: partner.id, status, errorCode: code, fields });
    }
    return partnerReply(res, partner, status, { error, code, ...extra });
  };
  try {
    // Test payment (Rs.1-10) when switched on for this partner; all other fields follow the production rules.
    let test = null;
    if (fields.test_payment === true) {
      const until = testMode.testUntil(partner.id);
      if (!until) return reply(403, "PARTNER_TEST_DISABLED", "Test payments are not switched on for this partner.");
      if (!testMode.validTestAmount(fields.amount)) {
        return reply(400, "VALIDATION_ERROR", "Validation Error", {
          details: [{ code: "custom", message: `Test amount must be ${testMode.TEST_MIN} to ${testMode.TEST_MAX} INR`, path: ["amount"] }],
        });
      }
      if (!testMode.testRollAllowed(partner.id, fields.student_roll)) {
        return reply(403, "PARTNER_TEST_ROLL", "Test payments are allowed only for the pilot roll numbers set for this partner.");
      }
      test = { until };
    } else if (fields.test_payment !== undefined && fields.test_payment !== false) {
      return reply(400, "VALIDATION_ERROR", "Validation Error", { details: [{ code: "custom", message: "test_payment must be true or false", path: ["test_payment"] }] });
    }
    // The partner owns and validates the amount; it is taken as signed and frozen on the order.
    const data = PartnerInitiateSchema.parse(fields);
    if (test) {
      data.remarks = testMode.testRemarks(data.amount, data.remarks);
      data.is_test = true;
    }
    const extra = PartnerFieldsSchema.parse(fields);
    if (!partner.categories.includes(data.payment_category)) {
      return reply(403, "PARTNER_CATEGORY", "This partner may not collect this fee category.");
    }
    if (data.payment_category === "PROGRAMME") {
      // Each fee has its own partner_ref: <application no.><suffix>, e.g. CPDFCI-2027-0001-REG.
      const expected = data.student_roll + PROGRAMME_FEES[data.course].fees[data.payment_subtype].refSuffix;
      if (extra.partner_ref !== expected) {
        return reply(400, "VALIDATION_ERROR", "Validation Error", {
          details: [{ code: "custom", message: `partner_ref must be ${expected}`, path: ["partner_ref"] }],
        });
      }
    }
    const returnUrl = allowedReturnUrl(partner, extra.return_url);
    if (!returnUrl) {
      return reply(400, "VALIDATION_ERROR", "Validation Error", {
        details: [{ code: "custom", message: `return_url must be HTTPS on ${partner.returnOrigin}`, path: ["return_url"] }],
      });
    }
    const { merchantTxnId } = await paymentService.initiatePartner(data, { id: partner.id, ref: extra.partner_ref, returnUrl });
    const { token, expiresAt } = issueCheckoutToken(merchantTxnId);
    const base = (process.env.APP_BASE_URL || "").replace(/\/$/, "");
    logger.info("partner.payment.created", { partner: partner.id, signKid, ...(test ? { test: true } : {}) });
    return partnerReply(res, partner, 201, {
      merchantTxnId,
      partner_ref: extra.partner_ref,
      amount: Number(data.amount).toFixed(2),
      ...(test ? { test: true, test_until: test.until.toISOString() } : {}),
      checkout_url: `${base}/pay/${token}`,
      expires_at: expiresAt,
    });
  } catch (err) {
    if (err.name === "ZodError") return reply(400, "VALIDATION_ERROR", "Validation Error", { details: err.issues });
    if (err.code === "ALREADY_PAID") return reply(409, "ALREADY_PAID", err.message, { merchantTxnId: err.merchantTxnId });
    if (err.code === "FEE_SETTLEMENT_UNAVAILABLE") return reply(503, "FEE_SETTLEMENT_UNAVAILABLE", err.message);
    logger.error("partner.payment.failed", { errorName: err.name, errorCode: err.code });
    return reply(500, "INITIATION_FAILED", "Failed to initiate payment");
  }
}

// Student's browser arrives from the partner portal with a checkout token: return the SBI form to post.
exports.checkout = async (req, res) => {
  const token = readCheckoutToken(req.params.token);
  if (!token) return apiError(res, 404, "CHECKOUT_INVALID", "This payment link is not valid.");
  try {
    const order = await paymentService.checkout(token.merchantTxnId);
    if (!order) return apiError(res, 404, "CHECKOUT_INVALID", "This payment link is not valid.");
    issueReceipt(res, token.merchantTxnId);
    if (token.expired && order.summary.status === "INITIATED") {
      return apiError(res, 410, "CHECKOUT_EXPIRED", "This payment link has expired.", { summary: order.summary });
    }
    return res.json(order);
  } catch (err) {
    if (err.code === "FEE_SETTLEMENT_UNAVAILABLE") return apiError(res, 503, "FEE_SETTLEMENT_UNAVAILABLE", err.message);
    logger.error("partner.checkout.failed", { errorName: err.name, errorCode: err.code });
    return apiError(res, 500, "INITIATION_FAILED", "Failed to prepare the payment");
  }
};

// The student pressed "Cancel" on the payment page. Closes the order (unless SBI already has it) and
// tells the browser where to go: back to the partner portal with a signed result, or to this portal's page.
exports.cancelCheckout = async (req, res) => {
  const token = readCheckoutToken(req.params.token);
  if (!token) return apiError(res, 404, "CHECKOUT_INVALID", "This payment link is not valid.");
  try {
    const order = await paymentService.cancelOrder(token.merchantTxnId);
    if (!order) return apiError(res, 404, "CHECKOUT_INVALID", "This payment link is not valid.");
    return res.json({ status: order.status, redirect: await returnLocation(order) });
  } catch (err) {
    logger.error("payment.cancel.failed", { errorName: err.name, errorCode: err.code });
    return apiError(res, 500, "CANCEL_FAILED", "The payment could not be cancelled. Please try again.");
  }
};

// What the partner's signed result carries about an order: utils/partnerResult.js.

// Where the student's browser goes once an order is settled: the partner's return_url with a signed
// result, or this portal's receipt page.
async function returnLocation(order) {
  const base = (process.env.APP_BASE_URL || "").replace(/\/$/, "");
  const partner = order?.partner_id && partnerConfig(order.partner_id);
  const back = partner && allowedReturnUrl(partner, order.partner_return_url);
  if (back) {
    return resultUrl(partner, back, partnerResult(order));
  }
  return `${base}/payment/${resultPage(order.status)}?merchantTxnId=${encodeURIComponent(order.merchantTxnId)}`;
}

const resultPage = status => status === "SUCCESS" ? "success" : ["FAILED", "CANCELLED", "EXPIRED"].includes(status) ? "failure" : "return";

// Signed status check for a partner's own orders (bank-verified while still open).
exports.partnerStatus = async (req, res) => {
  let partner;
  try {
    ({ partner } = await verifyPartnerToken(req));
  } catch (err) {
    return partnerAuthFailed(res, err);
  }
  try {
    const id = req.params.merchantTxnId;
    let order = /^JNTUGV[a-z0-9]{1,64}$/i.test(id) ? await paymentService.getPartnerOrder(id) : null;
    if (!order || order.partner_id !== partner.id) return partnerReply(res, partner, 404, { error: "Order not found.", code: "ORDER_NOT_FOUND" });
    if (["INITIATED", "PENDING"].includes(order.status)) {
      const asked = await throttledBankCheck(id).catch(err => {
        logger.warn("partner.status.bank_check_failed", { errorName: err.name, errorCode: err.code });
        return true; // a failed check may still have changed the order: read it again
      });
      if (asked) order = (await paymentService.getPartnerOrder(id)) || order;
    } else if (settlementDue(order)) {
      // Paid, not settled yet: ask SBI for the current clearance stage (throttled per order).
      const asked = await throttledBankCheck(id).catch(err => {
        logger.warn("partner.status.settlement_check_failed", { errorName: err.name, errorCode: err.code });
        return false;
      });
      if (asked) order = (await paymentService.getPartnerOrder(id)) || order;
    }
    return partnerReply(res, partner, 200, {
      merchantTxnId: order.merchantTxnId,
      partner_ref: order.partner_ref,
      status: order.status,
      amount: Number(order.amount).toFixed(2),
      ...(testMode.isTest(order) ? { test: true } : {}),
      // ATRN = SBI ePay transaction reference: verify the payment with this number.
      atrn: order.bankTxnId || null,
      // The payer's bank's own reference (e.g. UPI/NEFT number); informational, not a verification number.
      bank_reference: bankReference(order.gateway_response),
      payment_mode: order.payment_mode || null,
      paid_at: paidAt(order), // SBI's transaction date, India time
      // SBI ePay transaction charge, GST on it, who bore it, and what the student paid in all (for the receipt).
      ...paymentCharges(order),
      // Has SBI settled the money to the University's account? null unless SUCCESS. Not a condition for
      // confirming the application: confirm on status SUCCESS, withdraw only on REFUNDED.
      settlement: settlementOf(order),
      updated_at: order.updatedAt,
    });
  } catch (err) {
    logger.error("partner.status.failed", { errorName: err.name, errorCode: err.code });
    return partnerReply(res, partner, 500, { error: "Unable to fetch status", code: "STATUS_UNAVAILABLE" });
  }
};

// This portal's public keys (signature verification and encryption), for partner portals.
exports.partnerJwks = (req, res) => {
  try {
    res.set("Cache-Control", "public, max-age=300").json(publicJwks());
  } catch (err) {
    logger.error("partner.jwks.failed", { errorName: err.name });
    apiError(res, 500, "JWKS_UNAVAILABLE", "Public keys are unavailable.");
  }
};

exports.callbackHandler = async (req, res) => {
  try {
    const payment = await paymentService.callback(req.body);
    if (payment) {
      logger.info("payment.callback.verified", { status: payment.status });
    } else {
      logger.warn("payment.callback.unmatched");
    }
    res.json({ status: "OK" });
  } catch (err) {
    logger.error("payment.callback.failed", { errorName: err.name, errorCode: err.code });
    res.status(500).json({ error: "Callback failed" });
  }
};

exports.getPaymentStatus = async (req, res) => {
  try {
    const merchantTxnId = req.params.merchantTxnId;
    if (!canReadReceipt(req, merchantTxnId)) return res.status(403).json({ error: "Receipt access denied.", code: "RECEIPT_FORBIDDEN" });
    const status = await paymentService.getReceipt(merchantTxnId);
    if (!status) return res.status(404).json({ error: "Order not found.", code: "ORDER_NOT_FOUND" });
    res.json(status);
  } catch (err) {
    logger.error("payment.status.read.failed", { errorName: err.name, errorCode: err.code });
    res.status(500).json({ error: "Unable to fetch status", code: "STATUS_UNAVAILABLE" });
  }
};


exports.clientReturnHandler = async (req, res) => {
  const base = (process.env.APP_BASE_URL || "").replace(/\/$/, "");
  try {
    const result = await paymentService.callback({ ...req.query, ...req.body });
    if (!result) return res.redirect(303, base + "/payment/error");
    const page = resultPage(result.status);
    logger.info("payment.return.verified", { status: result.status, page });
    // Orders started by a partner portal go back to that portal with a signed result.
    const order = await paymentService.getPartnerOrder(result.merchantTxnId);
    const partner = order?.partner_id && partnerConfig(order.partner_id);
    const back = partner && allowedReturnUrl(partner, order.partner_return_url);
    if (back) {
      return res.redirect(303, await resultUrl(partner, back, partnerResult(order)));
    }
    return res.redirect(303, `${base}/payment/${page}?merchantTxnId=${encodeURIComponent(result.merchantTxnId)}`);
  } catch (err) {
    logger.warn("payment.return.verification.failed", {
      errorName: err.name,
      errorCode: err.code,
    });
    return res.redirect(303, base + "/payment/error");
  }
};
