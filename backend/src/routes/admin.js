// Admin panel API. Sessions and roles: middleware/adminAuth.js. Not cached, never framed.
const express = require("express");
const router = express.Router();
const admin = require("../controllers/adminController");
const { requireAdmin, requireSetup, requireRole, limitScope } = require("../middleware/adminAuth");
const { rateLimit } = require("../middleware/rateLimit");

const loginLimit = rateLimit({ name: "admin_login", windowMs: 15 * 60 * 1000, max: 10 });
const adminLimit = rateLimit({ name: "admin", windowMs: 60 * 1000, max: 240 });

router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  res.set("X-Robots-Tag", "noindex, nofollow");
  next();
});
router.use(adminLimit);

router.post("/login", loginLimit, admin.login);
// First sign-in only: show the authenticator QR code, then set a new password with the first code.
router.get("/setup", requireSetup, admin.setupStart);
router.post("/setup", loginLimit, requireSetup, admin.setupFinish);
router.post("/logout", admin.logout); // works for setup and full sessions
router.use(requireAdmin);
router.use(limitScope); // team accounts (payment_scope): their own payments only, read only
const canChange = requireRole("admin");
// CSV: admins (all payments) and team accounts (their own category; limitScope already checked).
const canExport = (req, res, next) => (req.admin.payment_scope ? next() : canChange(req, res, next));

router.get("/me", admin.me);
router.get("/overview", admin.overview);
router.get("/payments", admin.payments);
router.get("/payments.csv", canExport, admin.reportCsv);
router.get("/payments/:merchantTxnId", admin.payment);
router.post("/payments/payout-check", canChange, admin.payoutCheck); // before /:merchantTxnId routes
router.post("/payments/:merchantTxnId/verify", canChange, admin.verifyPayment);
router.get("/reports", admin.reports);
router.get("/reports.csv", canChange, admin.reportCsv);
router.get("/metrics", admin.metrics);
router.get("/metrics/bucket", admin.metricsBucket);
router.get("/partners", admin.partners);
router.get("/maintenance", admin.maintenanceState);
router.post("/maintenance", canChange, admin.setMaintenance);
router.post("/maintenance/windows", canChange, admin.createWindow);
router.put("/maintenance/windows/:id", canChange, admin.updateWindow);
router.post("/maintenance/windows/:id/cancel", canChange, admin.cancelWindow);
router.post("/maintenance/announcement", canChange, admin.setAnnouncement);
router.get("/contacts", admin.contacts);
router.post("/contacts", canChange, admin.saveContact);
router.put("/contacts/:id", canChange, admin.saveContact);
router.delete("/contacts/:id", canChange, admin.deleteContact);
router.get("/mail", admin.mailStatus);
router.get("/mail/log", admin.mailLog);
router.post("/mail/test", canChange, admin.testMail);
router.get("/audit", canChange, admin.auditLog);
router.get("/logs", canChange, admin.systemLog);

module.exports = router;
