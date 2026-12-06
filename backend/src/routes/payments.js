const express = require("express");
const router = express.Router();
const paymentController = require("../controllers/paymentController");
router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

function requireLivePayments(req, res, next) {
  if (process.env.PAYMENTS_ENABLED === "true" && process.env.SBI_ENVIRONMENT === "LIVE") return next();
  return res.status(503).json({ error: "Payments are temporarily unavailable.", code: "PAYMENTS_UNAVAILABLE" });
}

router.post("/initiate", requireLivePayments, paymentController.initiatePayment);
router.get("/initiate", (req, res) => res.set("Allow", "POST").sendStatus(405));
router.post("/callback", paymentController.callbackHandler);
router.post("/sbipush-response", paymentController.callbackHandler);
router.get("/status/:merchantTxnId", paymentController.getPaymentStatus);
router.get("/history/:studentRoll", (req, res) => res.status(403).json({ error: "Private payment history requires identity verification." }));

router.get("/return", paymentController.clientReturnHandler);
router.post("/return", paymentController.clientReturnHandler);

router.get("/payment-response/:merchantTxnId", paymentController.getPaymentStatus);

// Double Verification with SBI

module.exports = router;
