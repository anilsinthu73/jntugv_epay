const { livePaymentsEnabled } = require("../config/production");
const services = require("../config/services");
const logger = require("../utils/logger");

exports.getAnnouncement = (req, res) => {
  res.json({ title: "University fee payments", message: livePaymentsEnabled()
    ? "Select the service listed on your University fee notice. Keep your payment reference for future enquiries."
    : "Payments are temporarily unavailable. Please try again later." });
};

exports.healthCheck = (req, res) => {
  res.json({ status: "OK" });
};

exports.getConfig = (req, res) => {
  const enabled = livePaymentsEnabled();
  res.json({ maintenanceMode: !enabled, paymentsEnabled: enabled });
};

exports.getMaintenanceStatus = (req, res) => {
  const enabled = livePaymentsEnabled();
  res.json({
    active: !enabled,
    message: enabled ? "No scheduled maintenance" : "Payments are temporarily unavailable"
  });
};

exports.getLiveNotification = (req, res) => {
  res.json({ message: null });
};

exports.fullHealthStatus = async (req, res) => {
  try {
    await require("../models").sequelize.authenticate();
    res.json({ backend: "OK", mysql: "OK", payments: livePaymentsEnabled() ? "ENABLED" : "DISABLED" });
  } catch {
    res.status(503).json({ backend: "OK", mysql: "UNAVAILABLE", payments: "UNAVAILABLE" });
  }
};

// Which public payment services this browser may use (all of them in preview mode).
exports.getServices = (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json({ open: services.openServices(req), preview: services.hasPreview(req), previewHours: services.PREVIEW_HOURS });
};

// Testers enter the preview key on /preview to open the closed services in their own browser.
exports.startPreview = (req, res) => {
  res.set("Cache-Control", "no-store");
  if (!services.checkPreviewKey(req.body && req.body.key)) {
    logger.warn("preview.rejected");
    return res.status(403).json({ error: "Invalid preview key.", code: "PREVIEW_FORBIDDEN" });
  }
  services.issuePreview(res);
  logger.info("preview.started");
  return res.json({ preview: true, open: services.PUBLIC_CATEGORIES });
};

exports.endPreview = (req, res) => {
  res.set("Cache-Control", "no-store");
  services.clearPreview(res);
  return res.json({ preview: false, open: services.publicServices() });
};
