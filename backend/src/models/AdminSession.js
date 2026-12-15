// Signed-in admin sessions. Only a SHA-256 of the session token is stored.
module.exports = (sequelize, DataTypes) => sequelize.define("AdminSession", {
  token_hash: { type: DataTypes.STRING(64), allowNull: false, unique: true },
  user_id: { type: DataTypes.INTEGER, allowNull: false },
  scope: { type: DataTypes.ENUM("full", "setup"), allowNull: false, defaultValue: "full" }, // setup = first sign-in only
  expires_at: { type: DataTypes.DATE, allowNull: false },
  last_seen_at: { type: DataTypes.DATE, allowNull: false },
  ip: { type: DataTypes.STRING(64) },
  user_agent: { type: DataTypes.STRING(255) },
}, { tableName: "admin_sessions", timestamps: true, updatedAt: false, indexes: [{ fields: ["user_id"] }, { fields: ["expires_at"] }] });
