// Adds columns that later versions of the admin tables need (tables are created by sync(); this only adds).
const db = require("../models");

const ADDITIONS = {
  admin_users: {
    setup_required: "TINYINT(1) NOT NULL DEFAULT 1",
    password_expires_at: "DATETIME NULL",
    totp_pending: "VARCHAR(255) NULL",
    payment_scope: "VARCHAR(40) NULL",
  },
  admin_sessions: { scope: "ENUM('full','setup') NOT NULL DEFAULT 'full'" },
};

async function ensureAdminSchema() {
  const qi = db.sequelize.getQueryInterface();
  for (const [table, columns] of Object.entries(ADDITIONS)) {
    const existing = await qi.describeTable(table);
    for (const [name, type] of Object.entries(columns)) {
      if (!existing[name]) await db.sequelize.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${name}\` ${type}`);
    }
  }
  const users = await qi.describeTable("admin_users");
  if (users.totp_secret && !users.totp_secret.allowNull) {
    await db.sequelize.query("ALTER TABLE `admin_users` MODIFY `totp_secret` VARCHAR(255) NULL");
  }
}

module.exports = { ensureAdminSchema };
