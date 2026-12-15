// Every maintenance mail sent (or skipped / failed), so nobody is mailed twice for the same notice.
module.exports = (sequelize, DataTypes) => sequelize.define("MailLog", {
  window_id: { type: DataTypes.INTEGER },
  notice: { type: DataTypes.STRING(32), allowNull: false },        // announce, remind-60, start, end, test
  audience: { type: DataTypes.STRING(16), allowNull: false },      // PARTNER, STAFF, STUDENT, TEST
  recipient: { type: DataTypes.STRING(160), allowNull: false },
  status: { type: DataTypes.ENUM("SENT", "FAILED", "SKIPPED"), allowNull: false },
  error: { type: DataTypes.STRING(255) },
}, { tableName: "mail_log", timestamps: true, updatedAt: false,
  indexes: [{ fields: ["window_id", "notice"] }, { fields: ["createdAt"] }] });
