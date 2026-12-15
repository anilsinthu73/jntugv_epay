// Who did what in the admin panel (sign-ins, maintenance changes, mails, re-checks).
module.exports = (sequelize, DataTypes) => sequelize.define("AdminAudit", {
  username: { type: DataTypes.STRING(64) },
  action: { type: DataTypes.STRING(64), allowNull: false },
  detail: { type: DataTypes.STRING(500) },
  ip: { type: DataTypes.STRING(64) },
}, { tableName: "admin_audit", timestamps: true, updatedAt: false, indexes: [{ fields: ["createdAt"] }] });
