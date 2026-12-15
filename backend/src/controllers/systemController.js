const { livePaymentsEnabled } = require("../config/production");
const services = require("../config/services");
const logger = require("../utils/logger");
const maintenance = require("../services/maintenance");

exports.getAnnouncement = (req, res) => {
  const m = maintenance.current();
  if (m.active) return res.json({ title: m.title || "Maintenance", message: m.message });
  res.json({ title: "University fee payments", message: livePaymentsEnabled()
    ? "Select the service listed on your University fee notice. Keep your payment reference for future enquiries."
    : "Payments are temporarily unavailable. Please try again later." });
};

exports.healthCheck = (req, res) => {
  res.json({ status: "OK" });
};

exports.getConfig = (req, res) => {
  const enabled = livePaymentsEnabled() && !maintenance.current().active;
  res.json({ maintenanceMode: !enabled, paymentsEnabled: enabled });
};

// Live notice for the public site: maintenance now, or scheduled in the next 7 days (banner).
exports.getMaintenanceStatus = (req, res) => {
  res.set("Cache-Control", "no-store");
  const notice = maintenance.publicNotice();
  if (!livePaymentsEnabled() && !notice.active) {
    return res.json({ ...notice, active: true, title: "Payments unavailable", message: "Payments are temporarily unavailable. Please try again later." });
  }
  res.json(notice);
};

exports.getLiveNotification = exports.getMaintenanceStatus;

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
