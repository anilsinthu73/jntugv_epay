const paymentService = require("../services/paymentService");
const { issueReceipt, canReadReceipt } = require("../utils/receiptAccess");
const logger = require("../utils/logger");

const { PaymentInitiateSchema } = require("../validators/paymentValidator");

exports.initiatePayment = async (req, res) => {
  try {
    const validatedData = PaymentInitiateSchema.parse(req.body);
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
    const page = result.status === "SUCCESS"
      ? "success"
      : result.status === "FAILED"
        ? "failure"
        : "return";
    logger.info("payment.return.verified", { status: result.status, page });
    return res.redirect(303, `${base}/payment/${page}?merchantTxnId=${encodeURIComponent(result.merchantTxnId)}`);
  } catch (err) {
    logger.warn("payment.return.verification.failed", {
      errorName: err.name,
      errorCode: err.code,
    });
    return res.redirect(303, base + "/payment/error");
  }
};
