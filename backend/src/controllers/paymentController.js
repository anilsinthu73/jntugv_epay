const paymentService = require("../services/paymentService");
const { issueReceipt, canReadReceipt } = require("../utils/receiptAccess");

const { PaymentInitiateSchema } = require("../validators/paymentValidator");

exports.initiatePayment = async (req, res) => {
  try {
    const validatedData = PaymentInitiateSchema.parse(req.body);
    const data = await paymentService.initiate(validatedData);
    issueReceipt(res, data.merchantTxnId);
    res.json(data);
  } catch (err) {
    if (err.name === 'ZodError') {
      return res.status(400).json({ error: "Validation Error", details: err.issues });
    }
    console.error("Payment initiation failed", err.name);
    if (err.code === "FEE_SETTLEMENT_UNAVAILABLE") return res.status(503).json({ error: err.message });
    res.status(500).json({ error: "Failed to initiate payment" });
  }
};

exports.callbackHandler = async (req, res) => {
  try {
    await paymentService.callback(req.body);
    res.json({ status: "OK" });
  } catch (err) {
    console.error("Bank verification failed", err.name);
    res.status(500).json({ error: "Callback failed" });
  }
};

exports.getPaymentStatus = async (req, res) => {
  try {
    const merchantTxnId = req.params.merchantTxnId;
    if (!canReadReceipt(req, merchantTxnId)) return res.sendStatus(403);
    const status = await paymentService.getStatus(merchantTxnId);
    if (!status) return res.sendStatus(404);
    res.json(status);
  } catch (err) {
    res.status(500).json({ error: "Unable to fetch status" });
  }
};


exports.clientReturnHandler = async (req, res) => {
  const base = (process.env.APP_BASE_URL || "").replace(/\/$/, "");
  try {
    const result = await paymentService.callback({ ...req.query, ...req.body });
    if (!result) return res.redirect(303, base + "/payment/error");
    return res.redirect(303, base + "/payment/return?merchantTxnId=" + encodeURIComponent(result.merchantTxnId));
  } catch {
    return res.redirect(303, base + "/payment/error");
  }
};
