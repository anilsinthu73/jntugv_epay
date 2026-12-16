#!/usr/bin/env node
// Admin panel accounts, managed only on the server (there is no sign-up page).
//
// The username is a short name (registrar) or a University email (epay@jntugv.edu.in; then it is also the email).
//   node scripts/admin-users.js list
//   node scripts/admin-users.js create <username> --role admin|viewer --name "Full Name" [--email a@jntugv.edu.in] [--send] [--by "Requested by"]
//   node scripts/admin-users.js create <username> --scope SPECIAL_SUPPLEMENTARY --name "Team" [--email ...] [--send]
//     --scope makes a team account: view only, and it sees only that category's payments (list, detail, CSV).
//   node scripts/admin-users.js reset <username> [--name "Full Name"] [--email a@jntugv.edu.in] [--send] [--by "Requested by"]
//   --send mails the admin's name, account details, temporary password and the sign-in / OTP procedure.
//   node scripts/admin-users.js disable <username> | enable <username> | unlock <username>
//   node scripts/admin-users.js sign-out <username>        (ends all of the user's sessions)
//
// "create" and "reset" make a ONE-TIME PASSWORD, valid for 72 hours. With --send it is mailed from the support
// mailbox (support.epay@jntugv.edu.in) to the account's University email and not printed; otherwise it is
// printed here, to give in person or by phone. With it the person signs in at /admin, scans the QR code shown
// there into an authenticator app (Google / Microsoft Authenticator), and sets their own password.
// After that: password + 6-digit code. Whoever reads the mail first can set the account up, so mail only to the
// person's own University mailbox; they get a notice when setup is done, and the password works once, for 72 hours.
const path = require("node:path");
require("dotenv").config({ path: [path.resolve(__dirname, "../../.env"), path.resolve(__dirname, "../.env")] });
const { randomBytes } = require("node:crypto");
const db = require("../src/models");
const { hashPassword } = require("../src/utils/adminCrypto");
const { ensureAdminSchema } = require("../src/services/adminSchema");

const ONE_TIME_HOURS = 72;
// Payment categories a team account can be limited to (--scope).
const SCOPES = ["SPECIAL_SUPPLEMENTARY", "CERTIFICATE", "PROGRAMME", "ADMISSION", "PHD_FEE", "PGCP_COURSE", "HOSTEL_FEE", "AFFILIATION", "OTHER_FEE"];

const [command, usernameArg, ...rest] = process.argv.slice(2);
const flag = name => { const i = rest.indexOf(`--${name}`); return i >= 0 ? rest[i + 1] : undefined; };
const fail = msg => { console.error(msg); process.exit(1); };
const wantsSend = rest.includes("--send");

// 4 groups of 4 capitals and digits without look-alikes (no 0/O, 1/I/L, 2/Z, 5/S, 8/B): about 74 bits,
// easy to read out or type from a mail. Sign-in accepts it in any case.
function newPassword() {
  const alphabet = "ACDEFGHJKMNPQRTUVWXY34679";
  const max = 256 - (256 % alphabet.length); // no modulo bias
  const chars = [];
  while (chars.length < 16) for (const b of randomBytes(32)) if (b < max && chars.length < 16) chars.push(alphabet[b % alphabet.length]);
  return chars.join("").match(/.{4}/g).join("-");
}

function showOneTime(username, password, until) {
  const base = (process.env.APP_BASE_URL || "https://pay.jntugv.edu.in").replace(/\/$/, "");
  console.log("\n  ---- give this to the user in person or by phone; it is not shown again ----");
  console.log(`  Sign in at        : ${base}/admin`);
  console.log(`  Username          : ${username}`);
  console.log(`  One-time password : ${password}`);
  console.log(`  Valid until       : ${until.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST`);
  console.log("  First sign-in: leave the code empty, scan the QR code with Google/Microsoft Authenticator,");
  console.log("  then choose a new password and enter the 6-digit code.");
  console.log("  ---------------------------------------------------------------------------\n");
}

// Mails the one-time password when --send is given and mail works; prints it otherwise.
async function handOver(u, password, until, reset = false) {
  if (wantsSend) {
    const mailer = require("../src/services/mailer");
    if (!u.email) console.log("  Not mailed: the account has no email (add --email).");
    else if (!mailer.enabled()) console.log("  Not mailed: SMTP is not set up in backend/.env.");
    else {
      const status = await require("../src/services/adminMail").oneTimePassword(u, password, until, { reset, requestedBy: flag("by") });
      if (status === "SENT") return console.log(`  One-time password mailed to ${u.email} from ${mailer.supportEmail()} (valid ${ONE_TIME_HOURS} hours).`);
      console.log(`  Mail ${status.toLowerCase()}; showing the password here instead.`);
    }
  }
  showOneTime(u.username, password, until);
}

// One-time password + fresh authenticator enrolment on next sign-in.
function oneTimeFields() {
  const password = newPassword();
  const until = new Date(Date.now() + ONE_TIME_HOURS * 3600000);
  return { password, until, fields: { password_hash: hashPassword(password), password_expires_at: until, setup_required: true,
    totp_secret: null, totp_pending: null, totp_last_step: 0, failed_attempts: 0, locked_until: null } };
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
  await ensureAdminSchema();
  const username = String(usernameArg || "").trim().toLowerCase();
  const isEmail = /^[a-z0-9][a-z0-9._%+-]*@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(username);
  if (command !== "list" && !(isEmail || /^[a-z][a-z0-9._-]{2,63}$/.test(username)) || username.length > 64)
    fail("Username: an email address, or 3-64 characters: letters, digits . _ - (starting with a letter).");

  switch (command) {
    case "list": {
      const rows = await db.AdminUser.findAll({ order: [["username", "ASC"]], raw: true });
      for (const u of rows) console.log(`${u.username.padEnd(20)} ${u.role.padEnd(7)} ${(u.payment_scope ? `only ${u.payment_scope}` : "all payments").padEnd(28)} ${u.active ? "active  " : "disabled"} ${u.setup_required ? "setup pending " : "set up        "} last sign-in: ${u.last_login_at ? new Date(u.last_login_at).toISOString() : "never"}${u.locked_until && new Date(u.locked_until) > new Date() ? "  LOCKED" : ""}`);
      if (!rows.length) console.log("No admin users yet. Create one with: create <username> --role admin");
      break;
    }
    case "create": {
      const role = flag("role") || "viewer";
      if (!["admin", "viewer"].includes(role)) fail("--role must be admin or viewer.");
      const scope = flag("scope") ? String(flag("scope")).toUpperCase() : null;
      if (scope && !SCOPES.includes(scope)) fail(`--scope must be one of: ${SCOPES.join(", ")}.`);
      if (scope && role !== "viewer") fail("A --scope account is always view only; leave out --role admin.");
      if (await db.AdminUser.findOne({ where: { username } })) fail(`"${username}" already exists.`);
      const { password, until, fields } = oneTimeFields();
      const u = await db.AdminUser.create({ username, role, payment_scope: scope, display_name: flag("name") || null, email: flag("email") || (isEmail ? username : null), ...fields });
      console.log(`Created ${role} "${username}"${scope ? `, limited to ${scope} payments` : ""}.`);
      await handOver(u, password, until);
      break;
    }
    case "reset": case "reset-password": case "reset-2fa": {
      const u = await user(username);
      const { password, until, fields } = oneTimeFields();
      await u.update({ ...fields, ...(flag("email") ? { email: flag("email") } : {}), ...(flag("name") ? { display_name: flag("name") } : {}) });
      await db.AdminSession.destroy({ where: { user_id: u.id } });
      console.log(`"${username}" reset: old password and authenticator no longer work; their sessions were ended.`);
      await handOver(u, password, until, true);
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
      fail("Commands: list | create | reset | disable | enable | unlock | sign-out");
  }
  require("../src/services/mailer").close();
  await db.sequelize.close();
})().catch(err => fail(`Failed: ${err.message}`));
