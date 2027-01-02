const express = require("express");
const router = express.Router();
const systemController = require("../controllers/systemController");
const { rateLimit } = require("../middleware/rateLimit");

const previewLimit = rateLimit({ name: "preview", windowMs: 10 * 60 * 1000, max: 10 });
// The full check opens a database connection on every call: 30 a minute per address is plenty for monitoring.
const healthFullLimit = rateLimit({ name: "health_full", windowMs: 60 * 1000, max: 30 });

router.get("/announcement", systemController.getAnnouncement);
router.get("/health", systemController.healthCheck);
router.get("/config", systemController.getConfig);
router.get("/services", systemController.getServices);
router.post("/preview", previewLimit, systemController.startPreview);
router.delete("/preview", systemController.endPreview);
router.get("/maintenance", systemController.getMaintenanceStatus);
router.get("/notifications", systemController.getLiveNotification);
router.get("/health-full", healthFullLimit, systemController.fullHealthStatus);

module.exports = router;
