const express = require("express");
const router = express.Router();
const paymentController = require("../controllers/paymentController");

function paymentsPaused(req, res) {
  res.set("Cache-Control", "no-store");
  return res.status(503).json({
    error: "Payment initiation is disabled until live SBI configuration is verified",
    code: "JNTU-GV_PAY_PAUSE"
  });
}

function isPublicHttpsUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      !["localhost", "127.0.0.1", "::1"].includes(url.hostname);
  } catch {
    return false;
  }
}

function requireLivePayments(req, res, next) {
  const credentialsConfigured = [
    process.env.SBI_MERCHANT_ID,
    process.env.SBI_MERCHANT_KEY,
    process.env.SBI_ENCRYPTION_KEY_BASE64
  ].every(Boolean);
  const callbackUrl = process.env.SBI_PUSH_URL || process.env.CALLBACK_URL;
  const liveConfigurationReady =
    String(process.env.PAYMENTS_ENABLED).toUpperCase() === "TRUE" &&
    process.env.SBI_ENVIRONMENT === "LIVE" &&
    credentialsConfigured &&
    isPublicHttpsUrl(callbackUrl) &&
    isPublicHttpsUrl(process.env.RETURN_URL);

  if (!liveConfigurationReady) {
    return paymentsPaused(req, res);
  }
  return next();
}

router.post("/initiate", requireLivePayments, paymentController.initiatePayment);
router.get("/initiate", requireLivePayments, paymentController.initiatePaymentView);
router.post("/callback", paymentController.callbackHandler);
router.post("/sbipush-response", paymentController.callbackHandler);
router.get("/status/:merchantTxnId", paymentController.getPaymentStatus);
router.get("/history/:studentRoll", paymentController.getPaymentHistory);
router.post("/decrypt", paymentController.decryptPaymentData);

router.get("/return", paymentController.clientReturnHandler);
router.post("/return", paymentController.clientReturnHandler);

router.get("/payment-response/:merchantTxnId", paymentController.getPaymentStatus);

// Double Verification with SBI
router.get("/verify-bank/:merchantTxnId", paymentController.verifyWithBank);

module.exports = router;
