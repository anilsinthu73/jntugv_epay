// Runtime settings changed from the admin panel (e.g. maintenance mode), read by every request.
module.exports = (sequelize, DataTypes) => sequelize.define("PortalSetting", {
  key: { type: DataTypes.STRING(64), primaryKey: true },
  value: { type: DataTypes.TEXT },
  updated_by: { type: DataTypes.STRING(64) },
}, { tableName: "portal_settings", timestamps: true, createdAt: false });
