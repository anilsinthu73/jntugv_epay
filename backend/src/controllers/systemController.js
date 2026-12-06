const paymentsEnabled = () => process.env.PAYMENTS_ENABLED === "true";

exports.getAnnouncement = (req, res) => {
  res.json({ title: "University fee payments", message: paymentsEnabled()
    ? "Select the service listed on your University fee notice. Keep your payment reference for future enquiries."
    : "Payments are temporarily unavailable. Please try again later." });
};

exports.healthCheck = (req, res) => {
  res.json({ status: "OK" });
};

exports.getConfig = (req, res) => {
  res.json({ maintenanceMode: !paymentsEnabled(), paymentsEnabled: paymentsEnabled() });
};

exports.getMaintenanceStatus = (req, res) => {
  res.json({
    active: !paymentsEnabled(),
    message: paymentsEnabled() ? "No scheduled maintenance" : "Payments are temporarily unavailable"
  });
};

exports.getLiveNotification = (req, res) => {
  res.json({ message: null });
};

exports.fullHealthStatus = async (req, res) => {
  try {
    await require("../models").sequelize.authenticate();
    res.json({ backend: "OK", mysql: "OK", payments: paymentsEnabled() ? "ENABLED" : "DISABLED" });
  } catch {
    res.status(503).json({ backend: "OK", mysql: "UNAVAILABLE", payments: "UNAVAILABLE" });
  }
};
