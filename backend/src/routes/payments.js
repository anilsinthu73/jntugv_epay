const express = require("express");
const bodyParser = require("body-parser");
const router = express.Router();
const paymentController = require("../controllers/paymentController");
const { livePaymentsEnabled } = require("../config/production");
const { rateLimit } = require("../middleware/rateLimit");
// Admin maintenance mode: closes new payments and the payment page; returns, callbacks and status stay open.
const { guard: maintenanceGuard } = require("../services/maintenance");

// Generous per-IP limits: students in a college lab or exam centre often share one public IP.
const initiateLimit = rateLimit({ name: "initiate", windowMs: 10 * 60 * 1000, max: 60 });
const bankNotifyLimit = rateLimit({ name: "bank_notify", windowMs: 60 * 1000, max: 300 });
const readLimit = rateLimit({ name: "status", windowMs: 60 * 1000, max: 120 });
// A partner portal's server sends every student's request from one address, so it gets its own, larger budget.
const partnerLimit = rateLimit({ name: "partner", windowMs: 60 * 1000, max: 600 });
const initiateLimits = (req, res, next) => (req.get("X-Partner-Id") ? partnerLimit : initiateLimit)(req, res, next);
router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

function requireLivePayments(req, res, next) {
  if (livePaymentsEnabled()) return next();
  return res.status(503).json({ error: "Payments are temporarily unavailable.", code: "PAYMENTS_UNAVAILABLE" });
}

// Partner portals send an encrypted JOSE body (Content-Type: application/jose); see utils/partnerAuth.js.
const joseBody = bodyParser.text({ type: "application/jose", limit: "32kb" });
router.post("/initiate", initiateLimits, requireLivePayments, maintenanceGuard, joseBody, paymentController.initiatePayment);
router.get("/checkout/:token", readLimit, requireLivePayments, maintenanceGuard, paymentController.checkout);
router.post("/checkout/:token/cancel", readLimit, paymentController.cancelCheckout);
router.get("/partner/status/:merchantTxnId", partnerLimit, paymentController.partnerStatus);
router.get("/partner/jwks.json", readLimit, paymentController.partnerJwks);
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
