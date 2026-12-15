#!/usr/bin/env node
// Admin panel accounts, managed only on the server (there is no sign-up page).
//
//   node scripts/admin-users.js list
//   node scripts/admin-users.js create <username> --role admin|viewer [--name "Full Name"] [--email a@jntugv.edu.in]
//   node scripts/admin-users.js reset-password <username>
//   node scripts/admin-users.js reset-2fa <username>
//   node scripts/admin-users.js disable <username> | enable <username> | unlock <username>
//   node scripts/admin-users.js sign-out <username>        (ends all of the user's sessions)
//
// "create", "reset-password" and "reset-2fa" print a one-time password and/or authenticator key ONCE,
// for the person to set up. Give them in person or by phone, never by email or chat.
const path = require("node:path");
require("dotenv").config({ path: [path.resolve(__dirname, "../../.env"), path.resolve(__dirname, "../.env")] });
const { randomBytes } = require("node:crypto");
const db = require("../src/models");
const { hashPassword, newTotpSecret, sealSecret, otpauthUrl } = require("../src/utils/adminCrypto");

const [command, usernameArg, ...rest] = process.argv.slice(2);
const flag = name => { const i = rest.indexOf(`--${name}`); return i >= 0 ? rest[i + 1] : undefined; };
const fail = msg => { console.error(msg); process.exit(1); };

// 4 groups of 4 from an unambiguous alphabet: 80 bits, easy to read out.
function newPassword() {
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const bytes = randomBytes(16);
  const chars = [...bytes].map(b => alphabet[b % alphabet.length]).join("");
  return chars.match(/.{4}/g).join("-") + "-7";
}

function showSecrets(username, { password, secret }) {
  console.log("\n  ---- give these to the user in person; they are not shown again ----");
  if (password) console.log(`  One-time password : ${password}   (change it later with reset-password)`);
  if (secret) {
    console.log(`  Authenticator key : ${secret.match(/.{4}/g).join(" ")}`);
    console.log("  In Google/Microsoft Authenticator: Add account > Enter a setup key > Time based.");
    console.log(`  Or open as a link / QR: ${otpauthUrl(secret, username)}`);
  }
  console.log("  ---------------------------------------------------------------------\n");
}

async function user(username) {
  const u = await db.AdminUser.findOne({ where: { username } });
  if (!u) fail(`No admin user "${username}".`);
  return u;
}

(async () => {
  await db.sequelize.authenticate();
  await db.AdminUser.sync();
  await db.AdminSession.sync();
  const username = String(usernameArg || "").trim().toLowerCase();
  if (command !== "list" && !/^[a-z][a-z0-9._-]{2,63}$/.test(username)) fail("Username: 3-64 characters, letters, digits . _ - (starting with a letter).");

  switch (command) {
    case "list": {
      const rows = await db.AdminUser.findAll({ order: [["username", "ASC"]], raw: true });
      for (const u of rows) console.log(`${u.username.padEnd(20)} ${u.role.padEnd(7)} ${u.active ? "active  " : "disabled"} last sign-in: ${u.last_login_at ? new Date(u.last_login_at).toISOString() : "never"}${u.locked_until && new Date(u.locked_until) > new Date() ? "  LOCKED" : ""}`);
      if (!rows.length) console.log("No admin users yet. Create one with: create <username> --role admin");
      break;
    }
    case "create": {
      const role = flag("role") || "viewer";
      if (!["admin", "viewer"].includes(role)) fail("--role must be admin or viewer.");
      if (await db.AdminUser.findOne({ where: { username } })) fail(`"${username}" already exists.`);
      const password = newPassword(), secret = newTotpSecret();
      await db.AdminUser.create({ username, role, display_name: flag("name") || null, email: flag("email") || null,
        password_hash: hashPassword(password), totp_secret: sealSecret(secret) });
      console.log(`Created ${role} "${username}".`);
      showSecrets(username, { password, secret });
      break;
    }
    case "reset-password": {
      const u = await user(username);
      const password = newPassword();
      await u.update({ password_hash: hashPassword(password), failed_attempts: 0, locked_until: null });
      await db.AdminSession.destroy({ where: { user_id: u.id } });
      console.log(`Password reset for "${username}"; their sessions were ended.`);
      showSecrets(username, { password });
      break;
    }
    case "reset-2fa": {
      const u = await user(username);
      const secret = newTotpSecret();
      await u.update({ totp_secret: sealSecret(secret), totp_last_step: 0 });
      await db.AdminSession.destroy({ where: { user_id: u.id } });
      console.log(`New authenticator key for "${username}"; their sessions were ended.`);
      showSecrets(username, { secret });
      break;
    }
    case "disable": case "enable": {
      const u = await user(username);
      await u.update({ active: command === "enable" });
      if (command === "disable") await db.AdminSession.destroy({ where: { user_id: u.id } });
      console.log(`"${username}" ${command}d.`);
      break;
    }
    case "unlock": {
      const u = await user(username);
      await u.update({ failed_attempts: 0, locked_until: null });
      console.log(`"${username}" unlocked.`);
      break;
    }
    case "sign-out": {
      const u = await user(username);
      const n = await db.AdminSession.destroy({ where: { user_id: u.id } });
      console.log(`Ended ${n} session(s) of "${username}".`);
      break;
    }
    default:
      fail("Commands: list | create | reset-password | reset-2fa | disable | enable | unlock | sign-out");
  }
  await db.sequelize.close();
})().catch(err => fail(`Failed: ${err.message}`));
