// Admin panel API (/api/admin). Every route except /login requires a session (middleware/adminAuth.js);
// changes require the "admin" role. Personal data is minimised: lists show masked email and mobile.
const { Op, QueryTypes, literal } = require("sequelize");
const { clearanceOf, SUCCESS_STAGES, STAGE_BY_KEY, SETTLED_DESCRIPTIONS } = require("../utils/sbiStatus");
const { z } = require("zod");
const db = require("../models");
const logger = require("../utils/logger");
const QRCode = require("qrcode");
const { signIn, startSession, endSession, audit } = require("../middleware/adminAuth");
const { verifyPassword, hashPassword, passwordProblem, newTotpSecret, sealSecret, openSecret, verifyTotp, otpauthUrl } = require("../utils/adminCrypto");
const paymentService = require("../services/paymentService");
const maintenance = require("../services/maintenance");
const mailer = require("../services/mailer");
const adminMail = require("../services/adminMail");
const apiMetrics = require("../services/apiMetrics");
const { PARTNERS, partnerConfig, payKeys } = require("../utils/partnerAuth");
const { livePaymentsEnabled } = require("../config/production");
const { publicServices } = require("../config/services");

const Payment = db.Payment;
const STATUSES = ["INITIATED", "PENDING", "SUCCESS", "FAILED", "CANCELLED", "EXPIRED", "REFUNDED"];
const IST = "+05:30";

const bad = (res, error, details) => res.status(400).json({ error, code: "VALIDATION_ERROR", ...(details ? { details } : {}) });
const wrap = fn => (req, res) => fn(req, res).catch(err => {
  logger.error("admin.request_failed", { errorName: err.name, errorCode: err.code });
  res.status(500).json({ error: "Something went wrong. Please try again.", code: "ADMIN_ERROR" });
});

const maskEmail = e => (e && e.includes("@") ? e.replace(/^(.)(.*)(@.*)$/, (m, a, b, c) => a + "•".repeat(Math.min(b.length, 6)) + c) : e || null);
// SBI's stage of a payment (status description from the double verification), e.g. "Payment In Clearing",
// "Transaction Settled". For SUCCESS these are all successful payments at different settlement stages.
const bankStage = raw => { try { return JSON.parse(raw || "null")?.statusDescription || null; } catch { return null; } };
// SQL for the stored SBI status description (gateway_response is JSON text; anything else counts as none).
const STAGE_SQL = "CASE WHEN JSON_VALID(gateway_response) THEN COALESCE(JSON_UNQUOTE(JSON_EXTRACT(gateway_response, '$.statusDescription')), '') ELSE '' END";
const quoteFixed = d => `'${String(d).replace(/[^A-Za-z ]/g, "")}'`; // our own fixed descriptions only
const SETTLED_SQL = SETTLED_DESCRIPTIONS.map(quoteFixed).join(", ");
// Filter by clearance stage: a stage key, or UNSETTLED (paid, not settled yet).
function stageWhere(stage) {
  if (stage === "UNSETTLED") return literal(`(${STAGE_SQL}) NOT IN (${SETTLED_SQL})`);
  const s = STAGE_BY_KEY.get(stage);
  return s ? literal(`(${STAGE_SQL}) = ${quoteFixed(s.description)}`) : null;
}
const maskMobile = m => (m && m.length >= 4 ? "••••••" + m.slice(-4) : m || null);

// "YYYY-MM-DD" (India time) to a UTC range; defaults to the last 30 days.
function range(query) {
  const day = /^\d{4}-\d{2}-\d{2}$/;
  const today = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
  const to = day.test(query.to || "") ? query.to : today;
  const fromDefault = new Date(new Date(`${to}T00:00:00${IST}`).getTime() - 29 * 86400000 + 5.5 * 3600000).toISOString().slice(0, 10);
  const from = day.test(query.from || "") ? query.from : fromDefault;
  const start = new Date(`${from}T00:00:00${IST}`), end = new Date(`${to}T23:59:59.999${IST}`);
  if (!(start < end) || end - start > 400 * 86400000) return null;
  return { from, to, start, end };
}

/* ---------------------------- session ---------------------------- */

exports.login = wrap(async (req, res) => {
  const result = await signIn(req, req.body || {});
  if (result.error) return res.status(401).json({ error: result.error, code: "ADMIN_SIGNIN_FAILED" });
  if (result.setup) {
    // One-time password accepted: only the setup screen (QR code + new password) is open, for 15 minutes.
    await startSession(req, res, result.user, "setup");
    return res.json({ setup: true, user: { username: result.user.username, display_name: result.user.display_name } });
  }
  await startSession(req, res, result.user);
  await audit(req, result.user.username, "login");
  const { id, username, role, display_name, payment_scope } = result.user;
  res.json({ user: { id, username, role, display_name, payment_scope: payment_scope || null } });
});

exports.logout = wrap(async (req, res) => {
  await endSession(req, res);
  if (req.admin) await audit(req, req.admin.username, "logout");
  res.json({ ok: true });
});

exports.me = (req, res) => res.json({ user: req.admin });

/* ---------------------------- first sign-in setup ---------------------------- */

const ISSUER = "JntugvEpay Admin";

// The authenticator key to scan. The same key is shown until setup is finished (refreshing keeps it).
exports.setupStart = wrap(async (req, res) => {
  const user = await db.AdminUser.findByPk(req.admin.id);
  let secret;
  try { secret = user.totp_pending ? openSecret(user.totp_pending) : null; } catch { secret = null; }
  if (!secret) {
    secret = newTotpSecret();
    await user.update({ totp_pending: sealSecret(secret) });
  }
  const url = otpauthUrl(secret, user.username, ISSUER);
  const svg = await QRCode.toString(url, { type: "svg", margin: 2, errorCorrectionLevel: "M" });
  res.json({ username: user.username, issuer: ISSUER, key: secret.match(/.{1,4}/g).join(" "), qr: svg, otpauth: url,
    expiresAt: req.adminSession.expires_at });
});

const setupSchema = z.object({ password: z.string().max(200), code: z.string().regex(/^\d{6}$/, "Enter the 6-digit code from the app.") });

exports.setupFinish = wrap(async (req, res) => {
  const parsed = setupSchema.safeParse(req.body);
  if (!parsed.success) return bad(res, parsed.error.issues[0]?.message || "Invalid request.");
  const { password, code } = parsed.data;
  const problem = passwordProblem(password);
  if (problem) return bad(res, problem);
  const user = await db.AdminUser.findByPk(req.admin.id);
  if (verifyPassword(password, user.password_hash)) return bad(res, "Choose a new password, not the one-time password.");
  let secret;
  try { secret = openSecret(user.totp_pending); } catch { secret = null; }
  if (!secret) return bad(res, "Reload the page to show the QR code again.");
  const step = verifyTotp(secret, code);
  if (step === null) {
    await audit(req, user.username, "setup.failed", "wrong authenticator code");
    return bad(res, "That code does not match. Check the phone's time is automatic and try the newest code.");
  }
  const [done] = await db.AdminUser.update({
    password_hash: hashPassword(password), totp_secret: user.totp_pending, totp_pending: null, totp_last_step: step,
    setup_required: false, password_expires_at: null, failed_attempts: 0, locked_until: null, last_login_at: new Date(),
  }, { where: { id: user.id, setup_required: true } });
  if (!done) return res.status(409).json({ error: "Setup is already complete. Please sign in.", code: "ADMIN_SIGNIN" });
  await db.AdminSession.destroy({ where: { user_id: user.id } }); // the setup session (and any other) ends
  await startSession(req, res, user);                              // replaces the cookie with a full session
  await audit(req, user.username, "setup.completed");
  adminMail.setupCompleted(user, req.ip).catch(() => {}); // security notice; never blocks the sign-in
  res.json({ user: { id: user.id, username: user.username, role: user.role, display_name: user.display_name, payment_scope: user.payment_scope || null } });
});

/* ---------------------------- overview ---------------------------- */

exports.overview = wrap(async (req, res) => {
  const now = Date.now();
  const since = h => new Date(now - h * 3600000);
  const counts = async start => {
    const rows = await Payment.findAll({ where: { createdAt: { [Op.gte]: start } }, attributes: ["status", [db.sequelize.fn("COUNT", "*"), "n"], [db.sequelize.fn("SUM", db.sequelize.col("amount")), "amount"]], group: ["status"], raw: true });
    return Object.fromEntries(rows.map(r => [r.status, { count: Number(r.n), amount: Number(r.amount || 0) }]));
  };
  const [day, week, month, open, recent, traffic] = await Promise.all([
    counts(since(24)), counts(since(24 * 7)), counts(since(24 * 30)),
    Payment.count({ where: { status: { [Op.in]: ["INITIATED", "PENDING"] } } }),
    Payment.findAll({ order: [["createdAt", "DESC"]], limit: 8, raw: true,
      attributes: ["merchantTxnId", "payment_category", "partner_id", "student_name", "amount", "status", "createdAt"] }),
    db.sequelize.query(`SELECT SUM(hits) hits, SUM(CASE WHEN status >= 400 THEN hits ELSE 0 END) misses, SUM(CASE WHEN status >= 500 THEN hits ELSE 0 END) errors
      FROM api_metrics WHERE hour >= ?`, { replacements: [since(24)], type: QueryTypes.SELECT }),
  ]);
  const stalePending = await Payment.count({ where: { status: "PENDING", createdAt: { [Op.lt]: since(24 * 7) } } });
  // Paid in the last 30 days but not settled by SBI yet (in clearing, sighted, on hold).
  const [unsettled] = (await db.sequelize.query(`SELECT COUNT(*) n, COALESCE(SUM(amount), 0) amount, SUM((${STAGE_SQL}) = 'Transaction Hold') hold
    FROM payments WHERE status = 'SUCCESS' AND createdAt >= ? AND (${STAGE_SQL}) NOT IN (${SETTLED_SQL})`, { replacements: [since(24 * 30)], type: QueryTypes.SELECT })) || [];
  res.json({
    payments: { day, week, month, open, stalePending },
    clearance: { unsettled: Number(unsettled?.n || 0), amount: Number(unsettled?.amount || 0), hold: Number(unsettled?.hold || 0) },
    recent,
    traffic: { hits: Number(traffic[0]?.hits || 0), misses: Number(traffic[0]?.misses || 0), errors: Number(traffic[0]?.errors || 0) },
    portal: {
      paymentsEnabled: livePaymentsEnabled(),
      maintenance: maintenance.current(),
      publicServices: publicServices(),
      partners: Object.keys(PARTNERS).map(id => ({ id, connected: Boolean(safePartner(id)) })),
      mail: { enabled: mailer.enabled() },
    },
  });
});

function safePartner(id) {
  try { return partnerConfig(id); } catch { return null; }
}

/* ---------------------------- payments ---------------------------- */

const listQuery = z.object({
  status: z.enum(STATUSES).optional(),
  stage: z.enum(["UNSETTLED", ...SUCCESS_STAGES.map(s => s.key)]).optional(),
  category: z.string().regex(/^[A-Z_]{2,40}$/).optional(),
  partner: z.string().regex(/^([A-Z0-9]{2,32}|NONE)$/).optional(),
  q: z.string().trim().max(64).optional(),
  page: z.coerce.number().int().min(1).max(10000).default(1),
  size: z.coerce.number().int().min(10).max(100).default(25),
}).passthrough();

exports.payments = wrap(async (req, res) => {
  const parsed = listQuery.safeParse(req.query);
  if (!parsed.success) return bad(res, "Invalid filter.");
  const r = range(req.query);
  if (!r) return bad(res, "Invalid date range (at most 400 days).");
  const { status, stage, category, partner, q, page, size } = parsed.data;
  const where = { createdAt: { [Op.between]: [r.start, r.end] } };
  if (status) where.status = status;
  if (category) where.payment_category = category;
  if (partner) where.partner_id = partner === "NONE" ? null : partner;
  if (req.admin.payment_scope) where.payment_category = req.admin.payment_scope; // team accounts: own category only
  if (stage) { where.status = "SUCCESS"; where[Op.and] = [stageWhere(stage)]; } // clearance stages are of paid orders
  if (q) {
    const like = `%${q.replace(/[%_\\]/g, "\\$&")}%`;
    where[Op.or] = [{ merchantTxnId: q }, { bankTxnId: q }, { student_roll: { [Op.like]: like } }, { partner_ref: { [Op.like]: like } }, { student_name: { [Op.like]: like } }];
  }
  const { rows, count } = await Payment.findAndCountAll({
    where, order: [["createdAt", "DESC"]], limit: size, offset: (page - 1) * size, raw: true,
    attributes: ["merchantTxnId", "payment_category", "payment_type", "partner_id", "partner_ref", "student_roll", "student_name", "email", "mobile", "amount", "status", "bankTxnId", "payment_mode", "gateway_response", "createdAt", "updatedAt"],
  });
  res.json({ total: count, page, size, from: r.from, to: r.to,
    rows: rows.map(({ gateway_response, ...p }) => {
      const desc = bankStage(gateway_response);
      return { ...p, bank_stage: desc, clearance: clearanceOf(p.status, desc), email: maskEmail(p.email), mobile: maskMobile(p.mobile) };
    }) });
});

exports.payment = wrap(async (req, res) => {
  const id = req.params.merchantTxnId;
  if (!/^JNTUGV[a-z0-9]{1,64}$/i.test(id)) return res.status(404).json({ error: "Order not found.", code: "ORDER_NOT_FOUND" });
  const p = await Payment.findOne({ where: { merchantTxnId: id }, raw: true });
  if (!p || (req.admin.payment_scope && p.payment_category !== req.admin.payment_scope)) {
    return res.status(404).json({ error: "Order not found.", code: "ORDER_NOT_FOUND" });
  }
  let bank = null;
  try { bank = p.gateway_response ? JSON.parse(p.gateway_response) : null; } catch { bank = null; }
  const { gateway_response, transaction_id, ...order } = p;
  const full = req.admin.role === "admin" && !req.admin.payment_scope;
  if (!full) Object.assign(order, { email: maskEmail(order.email), mobile: maskMobile(order.mobile) });
  await audit(req, req.admin.username, "payment.view", id);
  res.json({ order, bank, clearance: clearanceOf(order.status, bank?.statusDescription) });
});

exports.verifyPayment = wrap(async (req, res) => {
  const id = req.params.merchantTxnId;
  if (!/^JNTUGV[a-z0-9]{1,64}$/i.test(id)) return res.status(404).json({ error: "Order not found.", code: "ORDER_NOT_FOUND" });
  const before = await Payment.findOne({ where: { merchantTxnId: id }, attributes: ["status"], raw: true });
  if (!before) return res.status(404).json({ error: "Order not found.", code: "ORDER_NOT_FOUND" });
  let result, error = null;
  try { result = await paymentService.verifyTransactionWithBank(id); } catch (err) { error = err.message; }
  const after = await Payment.findOne({ where: { merchantTxnId: id }, attributes: ["status", "bankTxnId", "payment_mode"], raw: true });
  await audit(req, req.admin.username, "payment.verify", `${id} ${before.status} -> ${after.status}${error ? " (bank check failed)" : ""}`);
  res.json({ before: before.status, after: after.status, bankRecord: result?.bankRecord !== false, atrn: after.bankTxnId, error: error ? "SBI could not confirm the order right now." : null });
});

/* ---------------------------- reports ---------------------------- */

exports.reports = wrap(async (req, res) => {
  const r = range(req.query);
  if (!r) return bad(res, "Invalid date range (at most 400 days).");
  const rep = [r.start, r.end];
  const q = (sql) => db.sequelize.query(sql, { replacements: rep, type: QueryTypes.SELECT });
  const day = `DATE(CONVERT_TZ(createdAt, '+00:00', '${IST}'))`;
  const [byDay, byCategory, byPartner, byStatus, byMode, byStage] = await Promise.all([
    q(`SELECT ${day} day, COUNT(*) orders, SUM(status='SUCCESS') paid, SUM(CASE WHEN status='SUCCESS' THEN amount ELSE 0 END) amount,
         SUM(status IN ('FAILED','CANCELLED','EXPIRED')) unpaid FROM payments WHERE createdAt BETWEEN ? AND ? GROUP BY day ORDER BY day`),
    q(`SELECT payment_category category, COUNT(*) orders, SUM(status='SUCCESS') paid, SUM(CASE WHEN status='SUCCESS' THEN amount ELSE 0 END) amount
         FROM payments WHERE createdAt BETWEEN ? AND ? GROUP BY payment_category ORDER BY amount DESC`),
    q(`SELECT COALESCE(partner_id, 'PORTAL') partner, COUNT(*) orders, SUM(status='SUCCESS') paid, SUM(CASE WHEN status='SUCCESS' THEN amount ELSE 0 END) amount
         FROM payments WHERE createdAt BETWEEN ? AND ? GROUP BY partner ORDER BY orders DESC`),
    q(`SELECT status, COUNT(*) orders, SUM(amount) amount FROM payments WHERE createdAt BETWEEN ? AND ? GROUP BY status`),
    q(`SELECT COALESCE(payment_mode, '—') mode, COUNT(*) orders, SUM(amount) amount FROM payments WHERE status='SUCCESS' AND createdAt BETWEEN ? AND ? GROUP BY mode ORDER BY orders DESC`),
    q(`SELECT ${STAGE_SQL} stage, COUNT(*) orders, SUM(amount) amount FROM payments WHERE status='SUCCESS' AND createdAt BETWEEN ? AND ? GROUP BY stage`),
  ]);
  const num = rows => rows.map(row => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v) && k !== "day" ? Number(v) : v])));
  res.json({ from: r.from, to: r.to, byDay: num(byDay), byCategory: num(byCategory), byPartner: num(byPartner), byStatus: num(byStatus), byMode: num(byMode),
    byStage: num(byStage).map(r => ({ ...r, clearance: clearanceOf("SUCCESS", r.stage) })) });
});

// CSV for Finance reconciliation. No email or mobile numbers.
exports.reportCsv = wrap(async (req, res) => {
  const r = range(req.query);
  if (!r) return bad(res, "Invalid date range (at most 400 days).");
  const where = { createdAt: { [Op.between]: [r.start, r.end] } };
  if (STATUSES.includes(req.query.status)) where.status = req.query.status;
  const scope = req.admin.payment_scope;
  if (scope) where.payment_category = scope; // team accounts: own category only
  const rows = await Payment.findAll({ where, order: [["createdAt", "ASC"]], raw: true, limit: 50000,
    attributes: ["createdAt", "merchantTxnId", "bankTxnId", "status", "amount", "payment_mode", "payment_category", "payment_type", "course", "partner_id", "partner_ref", "student_roll", "student_name", "remarks", "gateway_response"] });
  const cell = v => {
    let s = v instanceof Date ? new Date(v.getTime() + 5.5 * 3600000).toISOString().replace("T", " ").slice(0, 19) : String(v ?? "");
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // no spreadsheet formulas
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = ["Date (IST)", "Order no.", "ATRN", "Status", "SBI stage", "Amount", "Pay mode", "Category", "Type", "Course", "Partner", "Partner ref", "Roll / application no.", "Name", "Remarks"];
  const line = ({ gateway_response, ...p }) => { const v = Object.values(p); v.splice(4, 0, bankStage(gateway_response)); return v; };
  const csv = [head, ...rows.map(line)].map(line => line.map(cell).join(",")).join("\r\n");
  await audit(req, req.admin.username, "report.export", `${r.from}..${r.to} ${rows.length} rows`);
  res.set("Content-Type", "text/csv; charset=utf-8");
  const name = scope ? `jntugv-${scope.toLowerCase().replace(/_/g, "-")}-payments` : "jntugv-payments";
  res.set("Content-Disposition", `attachment; filename="${name}-${r.from}-to-${r.to}.csv"`);
  res.send("﻿" + csv);
});

/* ---------------------------- API traffic ---------------------------- */

exports.metrics = wrap(async (req, res) => {
  const hours = [24, 168, 720].includes(Number(req.query.hours)) ? Number(req.query.hours) : 24;
  await apiMetrics.flush();
  const since = new Date(Date.now() - hours * 3600000);
  const q = sql => db.sequelize.query(sql, { replacements: [since], type: QueryTypes.SELECT });
  const bucket = hours <= 24 ? "hour" : `DATE(CONVERT_TZ(hour, '+00:00', '${IST}'))`;
  const [routes, codes, series, partners] = await Promise.all([
    q(`SELECT route, SUM(hits) hits, SUM(CASE WHEN status < 400 THEN hits ELSE 0 END) ok, SUM(CASE WHEN status BETWEEN 400 AND 499 THEN hits ELSE 0 END) client_errors,
         SUM(CASE WHEN status >= 500 THEN hits ELSE 0 END) server_errors, ROUND(SUM(total_ms)/SUM(hits)) avg_ms, MAX(max_ms) max_ms
       FROM api_metrics WHERE hour >= ? GROUP BY route ORDER BY hits DESC`),
    q(`SELECT route, status, code, SUM(hits) hits FROM api_metrics WHERE hour >= ? AND status >= 400 GROUP BY route, status, code ORDER BY hits DESC LIMIT 50`),
    q(`SELECT ${bucket} bucket, SUM(hits) hits, SUM(CASE WHEN status >= 400 THEN hits ELSE 0 END) misses FROM api_metrics WHERE hour >= ? GROUP BY bucket ORDER BY bucket`),
    q(`SELECT partner_id, route, status, code, SUM(hits) hits FROM api_metrics WHERE hour >= ? AND partner_id <> '' GROUP BY partner_id, route, status, code ORDER BY partner_id, hits DESC`),
  ]);
  const num = rows => rows.map(row => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, typeof v === "string" && /^\d+$/.test(v) ? Number(v) : v])));
  res.json({ hours, routes: num(routes), codes: num(codes), series: num(series), partners: num(partners) });
});

/* ---------------------------- partners ---------------------------- */

exports.partners = wrap(async (req, res) => {
  const since = new Date(Date.now() - 7 * 86400000);
  const [traffic, orders, lastOrders] = await Promise.all([
    db.sequelize.query(`SELECT partner_id, SUM(hits) hits, SUM(CASE WHEN status < 400 THEN hits ELSE 0 END) ok, SUM(CASE WHEN code LIKE 'PARTNER\\_%' THEN hits ELSE 0 END) auth_failures, MAX(hour) last_hour
      FROM api_metrics WHERE hour >= ? AND partner_id <> '' GROUP BY partner_id`, { replacements: [since], type: QueryTypes.SELECT }),
    db.sequelize.query(`SELECT partner_id, status, COUNT(*) n, SUM(amount) amount FROM payments WHERE partner_id IS NOT NULL AND createdAt >= ? GROUP BY partner_id, status`,
      { replacements: [since], type: QueryTypes.SELECT }),
    db.sequelize.query(`SELECT partner_id, MAX(createdAt) last_order, MAX(CASE WHEN status='SUCCESS' THEN updatedAt END) last_paid FROM payments WHERE partner_id IS NOT NULL GROUP BY partner_id`,
      { type: QueryTypes.SELECT }),
  ]);
  const keyInfo = list => list.map((k, i) => ({ kid: k.kid, slot: i === 0 ? "current" : "next" }));
  let pay = { sign: [], enc: [] };
  try { const k = payKeys(); pay = { sign: keyInfo(k.sign), enc: keyInfo(k.enc) }; } catch { /* reported as missing */ }
  const partners = Object.entries(PARTNERS).map(([id, p]) => {
    let cfg = null, keyError = null;
    try { cfg = partnerConfig(id); } catch (err) { keyError = err.message; }
    const t = traffic.find(x => x.partner_id === id) || {};
    const o = orders.filter(x => x.partner_id === id);
    const last = lastOrders.find(x => x.partner_id === id) || {};
    return {
      id, name: p.name, categories: p.categories,
      returnOrigin: cfg?.returnOrigin || (process.env[p.returnOriginEnv] || p.defaultReturnOrigin),
      connected: Boolean(cfg), keyError,
      keys: cfg ? { sign: keyInfo(cfg.keys.sign), enc: keyInfo(cfg.keys.enc) } : null,
      week: {
        requests: Number(t.hits || 0), ok: Number(t.ok || 0), authFailures: Number(t.auth_failures || 0), lastSeen: t.last_hour || null,
        orders: Object.fromEntries(o.map(x => [x.status, Number(x.n)])),
        paidAmount: Number(o.find(x => x.status === "SUCCESS")?.amount || 0),
      },
      lastOrder: last.last_order || null, lastPaid: last.last_paid || null,
    };
  });
  res.json({ pay, partners, unknownPartnerRequests: Number(traffic.find(x => x.partner_id === "UNKNOWN")?.hits || 0) });
});

/* ---------------------------- maintenance ---------------------------- */

exports.maintenanceState = wrap(async (req, res) => {
  await maintenance.refresh();
  const windows = await db.MaintenanceWindow.findAll({ order: [["starts_at", "DESC"]], limit: 30, raw: true });
  const sent = await db.sequelize.query(`SELECT window_id, notice, status, COUNT(*) n FROM mail_log WHERE window_id IS NOT NULL GROUP BY window_id, notice, status`, { type: QueryTypes.SELECT });
  res.json({
    current: maintenance.current(), paymentsEnabled: livePaymentsEnabled(), mail: { enabled: mailer.enabled() },
    windows: windows.map(w => ({ ...w, notices_sent: JSON.parse(w.notices_sent || "[]"), mails: sent.filter(s => s.window_id === w.id).map(s => ({ notice: s.notice, status: s.status, count: Number(s.n) })) })),
  });
});

const toggleSchema = z.object({ on: z.boolean(), message: z.string().trim().max(500).optional() });

exports.setMaintenance = wrap(async (req, res) => {
  const parsed = toggleSchema.safeParse(req.body);
  if (!parsed.success) return bad(res, "Send { on: true|false, message }.");
  const state = await maintenance.setManual(parsed.data.on, parsed.data.message, req.admin.username);
  await audit(req, req.admin.username, parsed.data.on ? "maintenance.on" : "maintenance.off", parsed.data.message || null);
  res.json({ current: state });
});

const windowSchema = z.object({
  title: z.string().trim().min(3).max(150),
  message: z.string().trim().min(10).max(2000),
  starts_at: z.coerce.date(),
  ends_at: z.coerce.date(),
  audiences: z.array(z.enum(["PARTNER", "STAFF", "STUDENTS"])).max(3).default(["PARTNER", "STAFF", "STUDENTS"]),
  reminders: z.array(z.number().int().min(5).max(10080)).max(4).default([1440, 60]),
}).refine(w => w.ends_at > w.starts_at, { message: "End must be after start.", path: ["ends_at"] })
  .refine(w => w.ends_at - w.starts_at <= 3 * 86400000, { message: "A window may last at most 3 days.", path: ["ends_at"] })
  .refine(w => w.starts_at > Date.now() - 5 * 60000, { message: "Start must be in the future.", path: ["starts_at"] });

exports.createWindow = wrap(async (req, res) => {
  const parsed = windowSchema.safeParse(req.body);
  if (!parsed.success) return bad(res, parsed.error.issues[0]?.message || "Invalid maintenance window.", parsed.error.issues);
  const w = parsed.data;
  const overlap = await db.MaintenanceWindow.count({ where: { status: { [Op.in]: ["SCHEDULED", "ACTIVE"] }, starts_at: { [Op.lt]: w.ends_at }, ends_at: { [Op.gt]: w.starts_at } } });
  if (overlap) return bad(res, "This overlaps another scheduled window.");
  const row = await db.MaintenanceWindow.create({
    title: w.title, message: w.message, starts_at: w.starts_at, ends_at: w.ends_at,
    audiences: w.audiences.join(","), reminders: [...new Set(w.reminders)].join(","), created_by: req.admin.username,
  });
  await audit(req, req.admin.username, "maintenance.window.create", `#${row.id} ${w.title} ${w.starts_at.toISOString()}..${w.ends_at.toISOString()}`);
  maintenance.tick().catch(err => logger.error("maintenance.tick_failed", { errorName: err.name })); // announce now
  res.status(201).json({ window: row });
});

exports.cancelWindow = wrap(async (req, res) => {
  const win = await db.MaintenanceWindow.findByPk(Number(req.params.id), { raw: true });
  if (!win || !["SCHEDULED", "ACTIVE"].includes(win.status)) return res.status(404).json({ error: "No open window with that number.", code: "NOT_FOUND" });
  await db.MaintenanceWindow.update({ status: "CANCELLED" }, { where: { id: win.id } });
  const sent = JSON.parse(win.notices_sent || "[]");
  // Whoever was told about it is told it is off (or, if it was running, that payments are open again).
  if (sent.length) await maintenance.sendNotice(win, win.status === "ACTIVE" ? "end" : "cancel");
  await maintenance.refresh();
  await audit(req, req.admin.username, "maintenance.window.cancel", `#${win.id} ${win.title}`);
  res.json({ ok: true });
});

/* ---------------------------- contacts & mail ---------------------------- */

const contactSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email().max(160),
  group_name: z.enum(["PARTNER", "STAFF"]),
  partner_id: z.string().regex(/^[A-Z0-9]{2,32}$/).nullable().optional(),
  active: z.boolean().optional(),
});

exports.contacts = wrap(async (req, res) => {
  res.json({ contacts: await db.NotificationContact.findAll({ order: [["group_name", "ASC"], ["name", "ASC"]], raw: true }) });
});

exports.saveContact = wrap(async (req, res) => {
  const parsed = contactSchema.safeParse(req.body);
  if (!parsed.success) return bad(res, parsed.error.issues[0]?.message || "Invalid contact.");
  const id = req.params.id ? Number(req.params.id) : null;
  try {
    if (id) {
      const [n] = await db.NotificationContact.update(parsed.data, { where: { id } });
      if (!n) return res.status(404).json({ error: "Contact not found.", code: "NOT_FOUND" });
    } else {
      await db.NotificationContact.create(parsed.data);
    }
  } catch (err) {
    if (err.name === "SequelizeUniqueConstraintError") return bad(res, "This address is already in that group.");
    throw err;
  }
  await audit(req, req.admin.username, id ? "contact.update" : "contact.create", `${parsed.data.group_name} ${parsed.data.email}`);
  res.status(id ? 200 : 201).json({ ok: true });
});

exports.deleteContact = wrap(async (req, res) => {
  const c = await db.NotificationContact.findByPk(Number(req.params.id));
  if (!c) return res.status(404).json({ error: "Contact not found.", code: "NOT_FOUND" });
  await c.destroy();
  await audit(req, req.admin.username, "contact.delete", `${c.group_name} ${c.email}`);
  res.json({ ok: true });
});

exports.mailStatus = wrap(async (req, res) => {
  const [check, log] = await Promise.all([
    mailer.verify(),
    db.MailLog.findAll({ order: [["createdAt", "DESC"]], limit: 100, raw: true }),
  ]);
  res.json({ smtp: check, log: log.map(l => ({ ...l, recipient: l.audience === "STUDENT" ? maskEmail(l.recipient) : l.recipient })) });
});

exports.testMail = wrap(async (req, res) => {
  const to = z.string().trim().email().safeParse(req.body?.to);
  if (!to.success) return bad(res, "Enter a valid email address.");
  if (!mailer.enabled()) return res.status(409).json({ error: "Mail is not set up yet (SMTP settings in backend/.env).", code: "MAIL_DISABLED" });
  let status = "SENT", error = null;
  try {
    await mailer.send({ to: to.data, subject: `[${mailer.BRAND}] Test message`,
      text: `This is a test message from the JNTU-GV e-Payment Portal admin panel, sent by ${req.admin.username}. Mail is working.\n\n${mailer.footer().text}` });
  } catch (err) { status = "FAILED"; error = String(err.code || err.name).slice(0, 255); }
  await db.MailLog.create({ notice: "test", audience: "TEST", recipient: to.data, status, error });
  await audit(req, req.admin.username, "mail.test", `${to.data} ${status}`);
  res.status(status === "SENT" ? 200 : 502).json({ status, error });
});

exports.auditLog = wrap(async (req, res) => {
  res.json({ entries: await db.AdminAudit.findAll({ order: [["createdAt", "DESC"]], limit: 200, raw: true }) });
});
