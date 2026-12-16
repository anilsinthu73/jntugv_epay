// Admin panel accounts. Created and reset only on the server: backend/scripts/admin-users.js.
module.exports = (sequelize, DataTypes) => sequelize.define("AdminUser", {
  username: { type: DataTypes.STRING(64), allowNull: false, unique: true },
  display_name: { type: DataTypes.STRING(120) },
  email: { type: DataTypes.STRING(160) },
  role: { type: DataTypes.ENUM("admin", "viewer"), allowNull: false, defaultValue: "viewer" },
  // Set for a team account (e.g. SPECIAL_SUPPLEMENTARY): always view only, and it sees only that category's
  // payments (list, detail, CSV). Null = the whole panel.
  payment_scope: { type: DataTypes.STRING(40) },
  password_hash: { type: DataTypes.STRING(255), allowNull: false },  // scrypt$N$r$p$salt$hash
  // First sign-in (and after a reset): one-time password, then the user scans a QR code into an
  // authenticator app and sets their own password. Until then setup_required is true.
  setup_required: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  password_expires_at: { type: DataTypes.DATE },                     // one-time password valid until
  totp_secret: { type: DataTypes.STRING(255) },                      // AES-256-GCM encrypted base32 secret
  totp_pending: { type: DataTypes.STRING(255) },                     // shown as a QR code during setup
  totp_last_step: { type: DataTypes.BIGINT, allowNull: false, defaultValue: 0 }, // a code is accepted once
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  failed_attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  locked_until: { type: DataTypes.DATE },
  last_login_at: { type: DataTypes.DATE },
}, { tableName: "admin_users", timestamps: true });
