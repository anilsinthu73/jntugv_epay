const express = require("express");
const router = express.Router();
const paymentController = require("../controllers/paymentController");
const { livePaymentsEnabled } = require("../config/production");
const { rateLimit } = require("../middleware/rateLimit");

// Generous per-IP limits: students in a college lab or exam centre often share one public IP.
const initiateLimit = rateLimit({ name: "initiate", windowMs: 10 * 60 * 1000, max: 60 });
const bankNotifyLimit = rateLimit({ name: "bank_notify", windowMs: 60 * 1000, max: 300 });
const readLimit = rateLimit({ name: "status", windowMs: 60 * 1000, max: 120 });
router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

function requireLivePayments(req, res, next) {
  if (livePaymentsEnabled()) return next();
  return res.status(503).json({ error: "Payments are temporarily unavailable.", code: "PAYMENTS_UNAVAILABLE" });
}

router.post("/initiate", initiateLimit, requireLivePayments, paymentController.initiatePayment);
router.get("/initiate", (req, res) => res.set("Allow", "POST").status(405).json({ error: "Method not allowed.", code: "METHOD_NOT_ALLOWED" }));
router.post("/callback", bankNotifyLimit, paymentController.callbackHandler);
router.post("/sbipush-response", bankNotifyLimit, paymentController.callbackHandler);
router.get("/status/:merchantTxnId", readLimit, paymentController.getPaymentStatus);
router.get("/history/:studentRoll", (req, res) => res.status(403).json({ error: "Private payment history requires identity verification.", code: "HISTORY_FORBIDDEN" }));

router.get("/return", bankNotifyLimit, paymentController.clientReturnHandler);
router.post("/return", bankNotifyLimit, paymentController.clientReturnHandler);
router.get("/success", bankNotifyLimit, paymentController.clientReturnHandler);
router.post("/success", bankNotifyLimit, paymentController.clientReturnHandler);
router.get("/failure", bankNotifyLimit, paymentController.clientReturnHandler);
router.post("/failure", bankNotifyLimit, paymentController.clientReturnHandler);

router.get("/payment-response/:merchantTxnId", readLimit, paymentController.getPaymentStatus);

module.exports = router;
