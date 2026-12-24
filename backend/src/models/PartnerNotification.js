// Server-to-server notifications to partner portals (services/partnerNotify.js): one row per order and
// final status, so each result is delivered until the partner confirms it, and never twice once confirmed.
module.exports = (sequelize, DataTypes) => sequelize.define("PartnerNotification", {
  merchantTxnId: { type: DataTypes.STRING(64), allowNull: false },
  partner_id: { type: DataTypes.STRING(32), allowNull: false },
  order_status: { type: DataTypes.STRING(16), allowNull: false },   // SUCCESS, FAILED or EXPIRED
  attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  next_attempt_at: { type: DataTypes.DATE, allowNull: false },
  last_http_status: { type: DataTypes.INTEGER },
  last_error: { type: DataTypes.STRING(255) },
  delivered_at: { type: DataTypes.DATE },
  gave_up_at: { type: DataTypes.DATE },
}, {
  tableName: "partner_notifications",
  timestamps: true,
  indexes: [
    { unique: true, fields: ["merchantTxnId", "order_status"] },
    { fields: ["delivered_at", "gave_up_at", "next_attempt_at"] },
    { fields: ["partner_id", "createdAt"] },
  ],
});
