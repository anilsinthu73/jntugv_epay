// Admin panel API. Sessions and roles: middleware/adminAuth.js. Not cached, never framed.
const express = require("express");
const router = express.Router();
const admin = require("../controllers/adminController");
const { requireAdmin, requireRole } = require("../middleware/adminAuth");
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
router.use(requireAdmin);
const canChange = requireRole("admin");

router.post("/logout", admin.logout);
router.get("/me", admin.me);
router.get("/overview", admin.overview);
router.get("/payments", admin.payments);
router.get("/payments/:merchantTxnId", admin.payment);
router.post("/payments/:merchantTxnId/verify", canChange, admin.verifyPayment);
router.get("/reports", admin.reports);
router.get("/reports.csv", canChange, admin.reportCsv);
router.get("/metrics", admin.metrics);
router.get("/partners", admin.partners);
router.get("/maintenance", admin.maintenanceState);
router.post("/maintenance", canChange, admin.setMaintenance);
router.post("/maintenance/windows", canChange, admin.createWindow);
router.post("/maintenance/windows/:id/cancel", canChange, admin.cancelWindow);
router.get("/contacts", admin.contacts);
router.post("/contacts", canChange, admin.saveContact);
router.put("/contacts/:id", canChange, admin.saveContact);
router.delete("/contacts/:id", canChange, admin.deleteContact);
router.get("/mail", admin.mailStatus);
router.post("/mail/test", canChange, admin.testMail);
router.get("/audit", canChange, admin.auditLog);

module.exports = router;
