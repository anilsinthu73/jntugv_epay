// Admin panel accounts. Created and reset only on the server: backend/scripts/admin-users.js.
module.exports = (sequelize, DataTypes) => sequelize.define("AdminUser", {
  username: { type: DataTypes.STRING(64), allowNull: false, unique: true },
  display_name: { type: DataTypes.STRING(120) },
  email: { type: DataTypes.STRING(160) },
  role: { type: DataTypes.ENUM("admin", "viewer"), allowNull: false, defaultValue: "viewer" },
  password_hash: { type: DataTypes.STRING(255), allowNull: false },  // scrypt$N$r$p$salt$hash
  totp_secret: { type: DataTypes.STRING(255), allowNull: false },    // AES-256-GCM encrypted base32 secret
  totp_last_step: { type: DataTypes.BIGINT, allowNull: false, defaultValue: 0 }, // a code is accepted once
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  failed_attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  locked_until: { type: DataTypes.DATE },
  last_login_at: { type: DataTypes.DATE },
}, { tableName: "admin_users", timestamps: true });
