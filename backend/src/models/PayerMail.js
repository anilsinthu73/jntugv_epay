// Payment confirmation mail to the payer (services/payerMail.js): one row per paid order, so nobody is mailed
// twice. The address itself is not copied here; it stays only on the payment.
module.exports = (sequelize, DataTypes) => sequelize.define("PayerMail", {
  merchantTxnId: { type: DataTypes.STRING(100), allowNull: false, unique: true },
  status: { type: DataTypes.ENUM("QUEUED", "SENT", "FAILED", "SKIPPED"), allowNull: false, defaultValue: "QUEUED" },
  reason: { type: DataTypes.STRING(32) },          // why SKIPPED or FAILED: no_email, not_success, rejected, retries
  attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  next_attempt_at: { type: DataTypes.DATE },
  last_error: { type: DataTypes.STRING(255) },
  sent_at: { type: DataTypes.DATE },
}, { tableName: "payer_mails", timestamps: true,
  indexes: [{ fields: ["status", "next_attempt_at"] }] });
