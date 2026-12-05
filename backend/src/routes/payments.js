const express = require("express");
const router = express.Router();
const paymentController = require("../controllers/paymentController");
router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

function requireLocalSandbox(req, res, next) {
  const loopback = ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress);
  if (loopback && process.argv.includes("--local-sandbox") && process.env.SBI_ENVIRONMENT === "SANDBOX") return next();
  res.set("Cache-Control", "no-store");
  return res.status(503).json({
    error: "Payment initiation is temporarily paused",
    code: "JNTU-GV_PAY_PAUSE"
  });
}

router.post("/initiate", requireLocalSandbox, paymentController.initiatePayment);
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
