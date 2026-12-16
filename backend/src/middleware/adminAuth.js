// Admin panel sessions: password + authenticator code, then an httpOnly, SameSite=Strict cookie
// limited to /api/admin. Sessions end after 30 minutes idle or 8 hours, and on sign-out.
// First sign-in (or after a reset): the one-time password alone opens a 15-minute "setup" session that can
// only show the authenticator QR code and set a new password; finishing setup opens a full session.
// State-changing requests must also carry X-Admin-Request: 1 (a header other sites cannot send).
const { Op } = require("sequelize");
const db = require("../models");
const logger = require("../utils/logger");
const { clientIp } = require("./rateLimit");
const { verifyPassword, verifyTotp, openSecret, newSessionToken, tokenHash } = require("../utils/adminCrypto");

const COOKIE = "epay_admin";
const IDLE_MS = 30 * 60 * 1000;
const MAX_MS = 8 * 60 * 60 * 1000;
const MAX_FAILS = 5;
const LOCK_MS = 15 * 60 * 1000;
const SETUP_MS = 15 * 60 * 1000;
// Spent on an unknown username too, so timing does not reveal which usernames exist.
const DUMMY_HASH = "scrypt$32768$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";

const cookieOptions = { httpOnly: true, secure: true, sameSite: "strict", path: "/api/admin" };

function readCookie(req) {
  const prefix = COOKIE + "=";
  return (req.headers.cookie || "").split(";").map(v => v.trim()).find(v => v.startsWith(prefix))?.slice(prefix.length) || null;
}

async function audit(req, username, action, detail = null) {
  try {
    await db.AdminAudit.create({ username, action, detail: detail ? String(detail).slice(0, 500) : null, ip: clientIp(req) });
  } catch (err) {
    logger.warn("admin.audit_failed", { errorName: err.name });
  }
}

/** Returns { user } on success, { user, setup: true } for a first sign-in, or { error } (one message for every failure). */
async function signIn(req, { username, password, code }) {
  const fail = { error: "Invalid username, password or authenticator code." };
  const name = String(username || "").trim().toLowerCase();
  if (!name || name.length > 64 || typeof password !== "string" || password.length > 200) return fail;
  const user = await db.AdminUser.findOne({ where: { username: name } });
  if (!user || !user.active) {
    verifyPassword(password, DUMMY_HASH);
    await audit(req, name, "login.failed", "unknown or disabled user");
    return fail;
  }
  if (user.locked_until && new Date(user.locked_until) > new Date()) {
    await audit(req, name, "login.locked");
    return { error: "Too many failed attempts. Try again in 15 minutes." };
  }
  // One-time passwords are capitals and digits without spaces: spaces copied from the terminal or a mail are
  // ignored and lower-case letters are accepted. Personal passwords are checked exactly as typed.
  const oneTime = user.setup_required ? password.trim() : null;
  const passwordOk = oneTime === null ? verifyPassword(password, user.password_hash)
    : verifyPassword(oneTime, user.password_hash) || (oneTime !== oneTime.toUpperCase() && verifyPassword(oneTime.toUpperCase(), user.password_hash));
  if (passwordOk && user.setup_required) {
    if (user.password_expires_at && new Date(user.password_expires_at) < new Date()) {
      await audit(req, name, "login.failed", "one-time password expired");
      return { error: "This one-time password has expired. Ask the Software Development Cell for a new one." };
    }
    await user.update({ failed_attempts: 0, locked_until: null });
    await audit(req, name, "login.setup");
    return { user, setup: true };
  }
  let step = null;
  if (passwordOk) {
    try { step = verifyTotp(openSecret(user.totp_secret), code, { lastStep: Number(user.totp_last_step) }); } catch { step = null; }
  }
  if (!passwordOk || step === null) {
    const fails = user.failed_attempts + 1;
    await user.update({ failed_attempts: fails >= MAX_FAILS ? 0 : fails, locked_until: fails >= MAX_FAILS ? new Date(Date.now() + LOCK_MS) : user.locked_until });
    await audit(req, name, "login.failed", passwordOk ? "wrong authenticator code" : "wrong password");
    if (fails >= MAX_FAILS) logger.warn("admin.locked", { username: name });
    return fail;
  }
  // Conditional update: the same code cannot be used twice, even by two requests at once.
  const [used] = await db.AdminUser.update({ totp_last_step: step, failed_attempts: 0, locked_until: null, last_login_at: new Date() },
    { where: { id: user.id, totp_last_step: { [Op.lt]: step } } });
  if (!used) return fail;
  return { user };
}

async function startSession(req, res, user, scope = "full") {
  const token = newSessionToken();
  const now = new Date();
  const lifetime = scope === "setup" ? SETUP_MS : MAX_MS;
  await db.AdminSession.create({
    token_hash: tokenHash(token), user_id: user.id, scope, expires_at: new Date(now.getTime() + lifetime), last_seen_at: now,
    ip: clientIp(req), user_agent: String(req.get("User-Agent") || "").slice(0, 255),
  });
  res.cookie(COOKIE, token, { ...cookieOptions, maxAge: lifetime });
  await db.AdminSession.destroy({ where: { expires_at: { [Op.lt]: now } } });
}

async function endSession(req, res) {
  const token = readCookie(req);
  if (token) await db.AdminSession.destroy({ where: { token_hash: tokenHash(token) } });
  res.clearCookie(COOKIE, cookieOptions);
}

/** Requires a valid session of `scope`; sets req.admin = { id, username, role, display_name, payment_scope }. */
const requireAdmin = (req, res, next) => requireSession("full", req, res, next);
const requireSetup = (req, res, next) => requireSession("setup", req, res, next);

async function requireSession(scope, req, res, next) {
  try {
    if (req.method !== "GET" && req.get("X-Admin-Request") !== "1") {
      return res.status(403).json({ error: "Request refused.", code: "ADMIN_CSRF" });
    }
    const token = readCookie(req);
    const session = token && await db.AdminSession.findOne({ where: { token_hash: tokenHash(token) } });
    const now = Date.now();
    if (!session || (session.scope || "full") !== scope || new Date(session.expires_at) <= now || now - new Date(session.last_seen_at) > IDLE_MS) {
      if (session && (session.scope || "full") !== scope) {
        return res.status(401).json({ error: scope === "setup" ? "Setup is already complete. Please sign in." : "Finish setting up your account first.", code: scope === "setup" ? "ADMIN_SIGNIN" : "ADMIN_SETUP" });
      }
      if (session) await session.destroy();
      res.clearCookie(COOKIE, cookieOptions);
      return res.status(401).json({ error: "Please sign in.", code: "ADMIN_SIGNIN" });
    }
    const user = await db.AdminUser.findByPk(session.user_id, { attributes: ["id", "username", "role", "display_name", "payment_scope", "active", "setup_required"], raw: true });
    if (!user || !user.active || (scope === "full" && user.setup_required)) {
      await session.destroy();
      return res.status(401).json({ error: "Please sign in.", code: "ADMIN_SIGNIN" });
    }
    if (now - new Date(session.last_seen_at) > 60000) await session.update({ last_seen_at: new Date(now) });
    const { setup_required, active, ...admin } = user;
    req.admin = admin;
    req.adminSession = session;
    return next();
  } catch (err) {
    logger.error("admin.session_failed", { errorName: err.name });
    return res.status(500).json({ error: "Admin service unavailable.", code: "ADMIN_UNAVAILABLE" });
  }
}

/** Only the "admin" role may change anything; "viewer" accounts can only look. */
function requireRole(role) {
  return (req, res, next) => (req.admin?.role === role && !req.admin.payment_scope ? next() : res.status(403).json({ error: "Your account can only view.", code: "ADMIN_READ_ONLY" }));
}

/**
 * Team accounts (payment_scope set) may only read their own category's payments: the list, one payment and
 * the CSV. Everything else in the panel answers 403, and they can never change anything.
 */
const SCOPED_ROUTES = [/^\/me$/, /^\/payments$/, /^\/payments\/[^/]+$/, /^\/payments\.csv$/];
function limitScope(req, res, next) {
  if (!req.admin?.payment_scope) return next();
  if (req.method === "GET" && SCOPED_ROUTES.some(r => r.test(req.path))) return next();
  return res.status(403).json({ error: "Your account can only view its own payments.", code: "ADMIN_SCOPE" });
}

module.exports = { limitScope, signIn, startSession, endSession, requireAdmin, requireSetup, requireRole, audit, COOKIE, IDLE_MS, MAX_MS, SETUP_MS };
