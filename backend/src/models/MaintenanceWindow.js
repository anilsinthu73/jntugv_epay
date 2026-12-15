// Scheduled maintenance: the portal closes payments between starts_at and ends_at, and notices are mailed.
module.exports = (sequelize, DataTypes) => sequelize.define("MaintenanceWindow", {
  title: { type: DataTypes.STRING(150), allowNull: false },
  message: { type: DataTypes.TEXT, allowNull: false },
  starts_at: { type: DataTypes.DATE, allowNull: false },
  ends_at: { type: DataTypes.DATE, allowNull: false },
  audiences: { type: DataTypes.STRING(120), allowNull: false, defaultValue: "PARTNER,STAFF,STUDENTS" },
  reminders: { type: DataTypes.STRING(60), allowNull: false, defaultValue: "1440,60" }, // minutes before start
  status: { type: DataTypes.ENUM("SCHEDULED", "ACTIVE", "COMPLETED", "CANCELLED"), allowNull: false, defaultValue: "SCHEDULED" },
  notices_sent: { type: DataTypes.TEXT, allowNull: false, defaultValue: "[]" }, // ["announce","remind-1440","start","end"]
  created_by: { type: DataTypes.STRING(64) },
}, { tableName: "maintenance_windows", timestamps: true, indexes: [{ fields: ["status", "starts_at"] }] });
