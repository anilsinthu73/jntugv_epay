// People who receive maintenance mails: partner portal teams and University staff.
module.exports = (sequelize, DataTypes) => sequelize.define("NotificationContact", {
  name: { type: DataTypes.STRING(120), allowNull: false },
  email: { type: DataTypes.STRING(160), allowNull: false },
  group_name: { type: DataTypes.ENUM("PARTNER", "STAFF"), allowNull: false },
  partner_id: { type: DataTypes.STRING(32) },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
}, { tableName: "notification_contacts", timestamps: true, indexes: [{ unique: true, fields: ["email", "group_name"] }] });
