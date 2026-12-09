const { livePaymentsEnabled } = require("../config/production");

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
