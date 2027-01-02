// Admin panel API (/api/admin). Every route except /login requires a session (middleware/adminAuth.js);
// changes require the "admin" role. Personal data is minimised: lists show masked email and mobile.
const { Op, QueryTypes, literal } = require("sequelize");
const { clearanceOf, SUCCESS_STAGES, STAGE_BY_KEY, SETTLED_DESCRIPTIONS, PAID_OUT_DESCRIPTIONS, PAYOUT_CATEGORIES } = require("../utils/sbiStatus");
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
const { paymentCharges, settlementOf } = require("../utils/charges");
const logBuffer = require("../utils/logBuffer");
const sweep = require("../services/paymentSweep");
const { degreeDocuments: CERTIFICATE_TYPES } = require("../config/programmes.json");

// A certificate order's type (PC, MOI, ...) is kept in certificate_fee_details, not on the payment row,
// whose payment_type partners send as "CERTIFICATE". These look it up so the panel shows the real type.
async function certificateTypes(rows) {
  const ids = rows.filter(p => p.payment_category === "CERTIFICATE").map(p => p.transaction_id);
  if (!ids.length) return new Map();
  const found = await db.CertificateFeeDetail.findAll({ where: { paymentId: ids }, attributes: ["paymentId", "certificate_type"], raw: true });
  return new Map(found.map(d => [d.paymentId, d.certificate_type]));
}
const certificateName = code => (code && Object.hasOwn(CERTIFICATE_TYPES, code) ? CERTIFICATE_TYPES[code].name : code || null);
const { testFeeOf } = require("../utils/partnerTestMode");
const partnerSource = require("../utils/partnerSource");

const Payment = db.Payment;
const STATUSES = ["INITIATED", "PENDING", "SUCCESS", "FAILED", "CANCELLED", "EXPIRED", "REFUNDED"];
// EXPIRED = the student never reached or submitted SBI's page: no transaction took place. Since 2 Jan 2027 such
// orders are left out of the panel's lists, totals, reports and CSV (the order's own page still opens by its link).
const LISTED_STATUSES = STATUSES.filter(s => s !== "EXPIRED");
const NOT_EXPIRED = { [Op.ne]: "EXPIRED" };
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
const PAID_OUT_SQL = PAID_OUT_DESCRIPTIONS.map(quoteFixed).join(", ");
// Payout category of a paid order, in SQL: PAID_OUT, AWAITING_PAYOUT (Transaction Settled) or IN_PROCESS.
const CATEGORY_SQL = `CASE WHEN (${STAGE_SQL}) IN (${PAID_OUT_SQL}) THEN 'PAID_OUT' WHEN (${STAGE_SQL}) = ${quoteFixed(STAGE_BY_KEY.get("SETTLED").description)} THEN 'AWAITING_PAYOUT' ELSE 'IN_PROCESS' END`;
/** { PAID_OUT: {count, amount}, AWAITING_PAYOUT: ..., IN_PROCESS: ... } from rows of { category, n, amount }. */
const payoutTotals = rows => Object.fromEntries(PAYOUT_CATEGORIES.map(c => {
  const r = (Array.isArray(rows) ? rows : []).find(x => x.category === c.key);
  return [c.key, { count: Number(r?.n || 0), amount: Number(r?.amount || 0) }];
}));
// Filter by clearance stage: a stage key, or UNSETTLED (paid, not settled yet).
function stageWhere(stage) {
  if (stage === "UNSETTLED") return literal(`(${STAGE_SQL}) NOT IN (${SETTLED_SQL})`);
  if (stage === "NOT_PAID_OUT") return literal(`(${STAGE_SQL}) NOT IN (${PAID_OUT_SQL})`);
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
    const rows = await Payment.findAll({ where: { createdAt: { [Op.gte]: start }, is_test: false, status: NOT_EXPIRED }, attributes: ["status", [db.sequelize.fn("COUNT", "*"), "n"], [db.sequelize.fn("SUM", db.sequelize.col("amount")), "amount"]], group: ["status"], raw: true });
    return Object.fromEntries(rows.map(r => [r.status, { count: Number(r.n), amount: Number(r.amount || 0) }]));
  };
  const [day, week, month, open, recent, traffic, tests] = await Promise.all([
    counts(since(24)), counts(since(24 * 7)), counts(since(24 * 30)),
    Payment.count({ where: { status: { [Op.in]: ["INITIATED", "PENDING"] } } }),
    Payment.findAll({ where: { status: NOT_EXPIRED }, order: [["createdAt", "DESC"]], limit: 8, raw: true,
      attributes: ["merchantTxnId", "payment_category", "partner_id", "student_name", "amount", "status", "is_test", "createdAt"] }),
    db.sequelize.query(`SELECT SUM(hits) hits, SUM(CASE WHEN status >= 400 THEN hits ELSE 0 END) misses, SUM(CASE WHEN status >= 500 THEN hits ELSE 0 END) errors
      FROM api_metrics WHERE hour >= ?`, { replacements: [since(24)], type: QueryTypes.SELECT }),
    // Partner test payments (Rs.1-10) of the last 30 days: real SBI money, shown apart from the fee totals.
    db.sequelize.query(`SELECT COUNT(*) orders, SUM(status = 'SUCCESS') paid, COALESCE(SUM(CASE WHEN status = 'SUCCESS' THEN amount ELSE 0 END), 0) amount
      FROM payments WHERE is_test = 1 AND status <> 'EXPIRED' AND createdAt >= ?`, { replacements: [since(24 * 30)], type: QueryTypes.SELECT }),
  ]);
  const stalePending = await Payment.count({ where: { status: "PENDING", createdAt: { [Op.lt]: since(24 * 7) } } });
  // Paid in the last 30 days but not settled by SBI yet (in clearing, sighted, on hold).
  const [unsettled] = (await db.sequelize.query(`SELECT COUNT(*) n, COALESCE(SUM(amount), 0) amount, SUM((${STAGE_SQL}) = 'Transaction Hold') hold
    FROM payments WHERE status = 'SUCCESS' AND is_test = 0 AND createdAt >= ? AND (${STAGE_SQL}) NOT IN (${SETTLED_SQL})`, { replacements: [since(24 * 30)], type: QueryTypes.SELECT })) || [];
  const payout30 = await db.sequelize.query(`SELECT ${CATEGORY_SQL} category, COUNT(*) n, COALESCE(SUM(amount), 0) amount
    FROM payments WHERE status = 'SUCCESS' AND is_test = 0 AND createdAt >= ? GROUP BY category`, { replacements: [since(24 * 30)], type: QueryTypes.SELECT });
  res.json({
    payments: { day, week, month, open, stalePending },
    payout: payoutTotals(payout30), // last 30 days, paid orders
    tests: { orders: Number(tests[0]?.orders || 0), paid: Number(tests[0]?.paid || 0), amount: Number(tests[0]?.amount || 0) },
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

const SORTS = {
  newest: [["createdAt", "DESC"]], oldest: [["createdAt", "ASC"]],
  amount_desc: [["amount", "DESC"], ["createdAt", "DESC"]], amount_asc: [["amount", "ASC"], ["createdAt", "DESC"]],
};
const money = z.coerce.number().min(0).max(10000000);
const listQuery = z.object({
  status: z.enum(LISTED_STATUSES).optional(),
  stage: z.enum(["UNSETTLED", "NOT_PAID_OUT", ...SUCCESS_STAGES.map(s => s.key)]).optional(),
  category: z.string().regex(/^[A-Z_]{2,40}$/).optional(),
  partner: z.string().regex(/^([A-Z0-9]{2,32}|NONE)$/).optional(),
  mode: z.string().regex(/^([A-Z_]{1,20}|NONE)$/).optional(),
  min: money.optional(),
  max: money.optional(),
  q: z.string().trim().max(64).optional(),
  // Where q is looked for: everywhere (order no., ATRN, roll, partner ref, name), the roll / application no. only, or the name only.
  by: z.enum(["all", "roll", "name"]).default("all"),
  // Certificate type (PC, MOI, ...): certificate orders of that type only.
  cert: z.string().refine(v => Object.hasOwn(CERTIFICATE_TYPES, v)).optional(),
  sort: z.enum(Object.keys(SORTS)).default("newest"),
  page: z.coerce.number().int().min(1).max(10000).default(1),
  size: z.coerce.number().int().min(10).max(100).default(25),
  // live: real fee payments only (the default); test: partner Rs.1-10 test payments only; all: both.
  test: z.enum(["live", "test", "all"]).default("live"),
}).passthrough();

/** Payments filter from the query (dates in India time), for the list and the CSV. { error } when invalid. */
function paymentFilter(query, admin) {
  const parsed = listQuery.safeParse(Object.fromEntries(Object.entries(query).filter(([, v]) => v !== "")));
  if (!parsed.success) return { error: "Invalid filter." };
  const r = range(query);
  if (!r) return { error: "Invalid date range (at most 400 days)." };
  const { status, stage, category, partner, mode, min, max, q, by, cert, test } = parsed.data;
  if (min !== undefined && max !== undefined && min > max) return { error: "The lowest amount is above the highest." };
  const where = { createdAt: { [Op.between]: [r.start, r.end] } };
  const and = [];
  where.status = status || NOT_EXPIRED;
  if (test !== "all") where.is_test = test === "test";
  if (category) where.payment_category = category;
  if (partner) where.partner_id = partner === "NONE" ? null : partner;
  if (mode) where.payment_mode = mode === "NONE" ? null : mode;
  if (min !== undefined || max !== undefined) {
    where.amount = { ...(min !== undefined ? { [Op.gte]: min } : {}), ...(max !== undefined ? { [Op.lte]: max } : {}) };
  }
  if (cert) {
    if (category && category !== "CERTIFICATE") return { error: "A certificate type goes with the Certificate category." };
    where.payment_category = "CERTIFICATE";
    // cert is one of the known codes (checked above), so it is safe to escape into the subquery.
    and.push({ transaction_id: { [Op.in]: literal(`(SELECT paymentId FROM certificate_fee_details WHERE certificate_type = ${db.sequelize.escape(cert)})`) } });
  }
  if (admin.payment_scope) where.payment_category = admin.payment_scope; // team accounts: own category only
  if (stage) { where.status = "SUCCESS"; and.push(stageWhere(stage)); } // clearance stages are of paid orders
  if (q) {
    const like = `%${q.replace(/[%_\\]/g, "\\$&")}%`;
    if (by === "roll") and.push({ student_roll: { [Op.like]: like } });
    else if (by === "name") and.push({ student_name: { [Op.like]: like } });
    else and.push({ [Op.or]: [{ merchantTxnId: q }, { bankTxnId: q }, { student_roll: { [Op.like]: like } }, { partner_ref: { [Op.like]: like } }, { student_name: { [Op.like]: like } }] });
  }
  if (and.length) where[Op.and] = and;
  return { where, range: r, options: parsed.data };
}

exports.payments = wrap(async (req, res) => {
  const f = paymentFilter(req.query, req.admin);
  if (f.error) return bad(res, f.error);
  const { where, range: r, options: { page, size, sort } } = f;
  const scope = req.admin.payment_scope;
  const [{ rows, count }, byStatus, categories, modes, otherKind] = await Promise.all([
    Payment.findAndCountAll({
      where, order: SORTS[sort], limit: size, offset: (page - 1) * size, raw: true,
      attributes: ["transaction_id", "merchantTxnId", "payment_category", "payment_type", "partner_id", "partner_ref", "student_roll", "student_name", "email", "mobile", "amount", "status", "bankTxnId", "payment_mode", "gateway_response", "is_test", "createdAt", "updatedAt"],
    }),
    // Totals of everything the filter matches (all pages).
    Payment.findAll({ where, raw: true, group: ["status"],
      attributes: ["status", [db.sequelize.fn("COUNT", "*"), "n"], [db.sequelize.fn("SUM", db.sequelize.col("amount")), "amount"]] }),
    // Choices for the filters, from the data itself.
    Payment.findAll({ where: scope ? { payment_category: scope } : {}, attributes: [[db.sequelize.fn("DISTINCT", db.sequelize.col("payment_category")), "c"]], raw: true }),
    Payment.findAll({ where: { payment_mode: { [Op.ne]: null }, ...(scope ? { payment_category: scope } : {}) }, attributes: [[db.sequelize.fn("DISTINCT", db.sequelize.col("payment_mode")), "m"]], raw: true }),
    // How many orders of the other kind (test vs live) the same filter hides, so the list can say so.
    f.options.test === "all" ? 0 : Payment.count({ where: { ...where, is_test: f.options.test !== "test" } }),
  ]);
  // Paid orders the filter matches, by payout category (paid out / settled, awaiting payout / in process).
  const onlyUnpaid = f.options.status && f.options.status !== "SUCCESS"; // e.g. a FAILED list has no payouts
  const payoutRows = onlyUnpaid ? [] : await Payment.findAll({ where: { ...where, status: "SUCCESS" }, raw: true, group: [literal("category")],
    attributes: [[literal(CATEGORY_SQL), "category"], [db.sequelize.fn("COUNT", "*"), "n"], [db.sequelize.fn("SUM", db.sequelize.col("amount")), "amount"]] });
  const list = v => (Array.isArray(v) ? v : []);
  const certs = await certificateTypes(list(rows));
  const summary = Object.fromEntries(list(byStatus).map(x => [x.status, { count: Number(x.n), amount: Number(x.amount || 0) }]));
  res.json({ total: count, page, size, sort, test: f.options.test, hidden: Number(otherKind || 0), from: r.from, to: r.to, summary, payout: payoutTotals(payoutRows),
    choices: { categories: list(categories).map(x => x.c).filter(Boolean).sort(), modes: list(modes).map(x => x.m).filter(Boolean).sort() },
    rows: rows.map(({ gateway_response, transaction_id, ...p }) => {
      const desc = bankStage(gateway_response);
      const code = certs.get(transaction_id) || null;
      if (code) Object.assign(p, { certificate_type: code, certificate_name: certificateName(code) });
      return { ...p, is_test: Boolean(p.is_test), bank_stage: desc, clearance: clearanceOf(p.status, desc), email: maskEmail(p.email), mobile: maskMobile(p.mobile) };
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
  // Admin actions on this order (re-checks, views), for full admins only.
  const history = full ? await db.AdminAudit.findAll({ where: { action: { [Op.in]: ["payment.verify", "payment.view"] }, detail: { [Op.like]: `${id}%` } },
    order: [["createdAt", "DESC"]], limit: 30, raw: true, attributes: ["createdAt", "username", "action", "detail"] }) : undefined;
  const code = (await certificateTypes([p])).get(p.transaction_id);
  if (code) Object.assign(order, { certificate_type: code, certificate_name: certificateName(code) });
  order.is_test = Boolean(order.is_test);
  if (order.is_test) order.test_fee = testFeeOf(order.remarks);
  res.json({ order, bank, clearance: clearanceOf(order.status, bank?.statusDescription),
    charges: p.status === "SUCCESS" ? paymentCharges(p) : null, settlement: settlementOf(p), recheck: recheckPlan(), ...(history ? { history } : {}) });
});

// How often the sweep asks SBI about a paid order that is not settled yet (services/paymentSweep.js).
function recheckPlan() {
  const { clearanceHours, clearanceDays } = sweep.settings();
  return { hours: clearanceHours, days: clearanceDays };
}

// "Ask SBI now": re-check paid orders of the last 30 days that SBI has not paid out yet, oldest check first,
// a batch at a time with a pause between calls, and say what moved. One run at a time, at most every 2 minutes.
const PAYOUT_CHECK = { batch: 40, pauseMs: 500, spacingMs: 120000 };
let payoutCheckRunning = false, payoutCheckLast = 0;
exports.payoutCheck = wrap(async (req, res) => {
  if (payoutCheckRunning) return res.status(409).json({ error: "A check is already running.", code: "BUSY" });
  const wait = payoutCheckLast + PAYOUT_CHECK.spacingMs - Date.now();
  if (wait > 0) return res.status(429).json({ error: `Asked SBI a moment ago. Try again in ${Math.ceil(wait / 1000)} s.`, code: "TOO_SOON" });
  payoutCheckRunning = true;
  try {
    const where = { status: "SUCCESS", createdAt: { [Op.gte]: new Date(Date.now() - 30 * 86400000) }, [Op.and]: [literal(`(${STAGE_SQL}) NOT IN (${PAID_OUT_SQL})`)] };
    if (req.admin.payment_scope) where.payment_category = req.admin.payment_scope;
    const [due, total] = await Promise.all([
      Payment.findAll({ where, attributes: ["merchantTxnId", "amount", "gateway_response"], order: [["updatedAt", "ASC"]], limit: PAYOUT_CHECK.batch, raw: true }),
      Payment.count({ where }),
    ]);
    const categoryOf = gr => settlementOf({ status: "SUCCESS", gateway_response: gr })?.category || "IN_PROCESS";
    const moved = {}, result = { checked: 0, failed: 0, nowPaidOut: 0, nowPaidOutAmount: 0 };
    for (const order of due) {
      if (result.checked) await new Promise(r => setTimeout(r, PAYOUT_CHECK.pauseMs));
      result.checked++;
      const before = categoryOf(order.gateway_response);
      try {
        await paymentService.verifyTransactionWithBank(order.merchantTxnId);
        const now = await Payment.findOne({ where: { merchantTxnId: order.merchantTxnId }, attributes: ["gateway_response"], raw: true });
        const after = categoryOf(now?.gateway_response);
        if (after !== before) moved[`${before}->${after}`] = (moved[`${before}->${after}`] || 0) + 1;
        if (after === "PAID_OUT" && before !== "PAID_OUT") { result.nowPaidOut++; result.nowPaidOutAmount += Number(order.amount); }
      } catch { result.failed++; }
    }
    payoutCheckLast = Date.now();
    await audit(req, req.admin.username, "payment.payout_check", `checked ${result.checked} of ${total}, now paid out ${result.nowPaidOut}, failed ${result.failed}`);
    res.json({ ...result, moved, remaining: Math.max(0, total - result.checked) });
  } finally { payoutCheckRunning = false; }
});

exports.verifyPayment = wrap(async (req, res) => {
  const id = req.params.merchantTxnId;
  if (!/^JNTUGV[a-z0-9]{1,64}$/i.test(id)) return res.status(404).json({ error: "Order not found.", code: "ORDER_NOT_FOUND" });
  const before = await Payment.findOne({ where: { merchantTxnId: id }, attributes: ["status"], raw: true });
  if (!before) return res.status(404).json({ error: "Order not found.", code: "ORDER_NOT_FOUND" });
  let result, error = null;
  try { result = await paymentService.verifyTransactionWithBank(id); } catch (err) { error = err; }
  const after = await Payment.findOne({ where: { merchantTxnId: id }, attributes: ["status", "bankTxnId", "payment_mode"], raw: true });
  await audit(req, req.admin.username, "payment.verify", `${id} ${before.status} -> ${after.status}${error ? " (bank check failed)" : ""}`);
  res.json({ before: before.status, after: after.status, bankRecord: result?.bankRecord !== false, atrn: after.bankTxnId, error: !error ? null : error.code === "SBI_UNREACHABLE"
      ? "SBI's status service did not answer (network). Nothing changed; try again in a minute."
      : "SBI could not confirm the order right now." });
});

/* ---------------------------- reports ---------------------------- */

exports.reports = wrap(async (req, res) => {
  const r = range(req.query);
  if (!r) return bad(res, "Invalid date range (at most 400 days).");
  const rep = [r.start, r.end];
  const q = (sql) => db.sequelize.query(sql, { replacements: rep, type: QueryTypes.SELECT });
  const day = `DATE(CONVERT_TZ(createdAt, '+00:00', '${IST}'))`;
  const [byDay, byCategory, byPartner, byStatus, byMode, byStage, tests] = await Promise.all([
    q(`SELECT ${day} day, COUNT(*) orders, SUM(status='SUCCESS') paid, SUM(CASE WHEN status='SUCCESS' THEN amount ELSE 0 END) amount,
         SUM(status IN ('FAILED','CANCELLED')) unpaid FROM payments WHERE is_test = 0 AND status <> 'EXPIRED' AND createdAt BETWEEN ? AND ? GROUP BY day ORDER BY day`),
    q(`SELECT payment_category category, COUNT(*) orders, SUM(status='SUCCESS') paid, SUM(CASE WHEN status='SUCCESS' THEN amount ELSE 0 END) amount
         FROM payments WHERE is_test = 0 AND status <> 'EXPIRED' AND createdAt BETWEEN ? AND ? GROUP BY payment_category ORDER BY amount DESC`),
    q(`SELECT COALESCE(partner_id, 'PORTAL') partner, COUNT(*) orders, SUM(status='SUCCESS') paid, SUM(CASE WHEN status='SUCCESS' THEN amount ELSE 0 END) amount
         FROM payments WHERE is_test = 0 AND status <> 'EXPIRED' AND createdAt BETWEEN ? AND ? GROUP BY partner ORDER BY orders DESC`),
    q(`SELECT status, COUNT(*) orders, SUM(amount) amount FROM payments WHERE is_test = 0 AND status <> 'EXPIRED' AND createdAt BETWEEN ? AND ? GROUP BY status`),
    q(`SELECT COALESCE(payment_mode, '—') mode, COUNT(*) orders, SUM(amount) amount FROM payments WHERE status='SUCCESS' AND is_test = 0 AND createdAt BETWEEN ? AND ? GROUP BY mode ORDER BY orders DESC`),
    q(`SELECT ${STAGE_SQL} stage, COUNT(*) orders, SUM(amount) amount FROM payments WHERE status='SUCCESS' AND is_test = 0 AND createdAt BETWEEN ? AND ? GROUP BY stage`),
    // Partner test payments: real Rs.1-10 SBI payments, listed apart so Finance can match them in SBI's report.
    q(`SELECT COALESCE(partner_id, 'PORTAL') partner, COUNT(*) orders, SUM(status='SUCCESS') paid, SUM(CASE WHEN status='SUCCESS' THEN amount ELSE 0 END) amount
         FROM payments WHERE is_test = 1 AND status <> 'EXPIRED' AND createdAt BETWEEN ? AND ? GROUP BY partner ORDER BY partner`),
  ]);
  const num = rows => rows.map(row => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v) && k !== "day" ? Number(v) : v])));
  res.json({ from: r.from, to: r.to, byDay: num(byDay), byCategory: num(byCategory), byPartner: num(byPartner), byStatus: num(byStatus), byMode: num(byMode), tests: num(tests),
    byStage: num(byStage).map(r => ({ ...r, clearance: clearanceOf("SUCCESS", r.stage) })),
    byPayout: payoutTotals(Object.values(num(byStage).reduce((acc, r) => {
      const key = ({ PAID_OUT: "PAID_OUT", SETTLED: "AWAITING_PAYOUT" })[clearanceOf("SUCCESS", r.stage)?.key] || "IN_PROCESS";
      acc[key] = acc[key] || { category: key, n: 0, amount: 0 };
      acc[key].n += Number(r.orders || 0); acc[key].amount += Number(r.amount || 0);
      return acc;
    }, {}))) });
});

// CSV for Finance reconciliation, with the same filters as the payments list. No email or mobile numbers.
exports.reportCsv = wrap(async (req, res) => {
  const f = paymentFilter(req.query, req.admin);
  if (f.error) return bad(res, f.error);
  const { where, range: r, options: { sort } } = f;
  const scope = req.admin.payment_scope;
  const rows = await Payment.findAll({ where, order: sort === "newest" ? [["createdAt", "ASC"]] : SORTS[sort], raw: true, limit: 50000,
    attributes: ["createdAt", "merchantTxnId", "bankTxnId", "status", "amount", "payment_mode", "payment_category", "payment_type", "course", "partner_id", "partner_ref", "student_roll", "student_name", "remarks", "is_test", "gateway_response", "transaction_id"] });
  const certs = await certificateTypes(rows);
  // Reference numbers stay text in Excel: the ATRN always, and any other cell of only digits that is 11 or more
  // long or starts with 0 (Excel would show 1.78748E+12 or drop the zero). ="..." holds digits only, so it is safe.
  const TEXT_COLUMNS = new Set([2]); // ATRN
  const cell = (v, i, row) => {
    let s = v instanceof Date ? new Date(v.getTime() + 5.5 * 3600000).toISOString().replace("T", " ").slice(0, 19) : String(v ?? "");
    if (row && /^\d+$/.test(s) && (TEXT_COLUMNS.has(i) || s.length >= 11 || /^0\d/.test(s))) s = `="${s}"`;
    else if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // no spreadsheet formulas
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = ["Date (IST)", "Order no.", "ATRN", "Status", "SBI stage", "Amount", "Pay mode", "Category", "Type", "Course", "Partner", "Partner ref", "Roll / application no.", "Name", "Remarks",
    "Test payment", "Transaction charge", "GST on charge", "Charges paid by", "Total paid", "Settled", "Payout"];
  const PAYOUT_NAMES = Object.fromEntries(PAYOUT_CATEGORIES.map(c => [c.key, c.label]));
  const line = ({ gateway_response, is_test, transaction_id, ...p }) => {
    const code = certs.get(transaction_id);
    if (code) p.payment_type = `${certificateName(code)} (${code})`; // the "Type" column: the certificate, not "CERTIFICATE"
    const v = Object.values(p);
    v.push(is_test ? "Yes" : "No");
    v.splice(4, 0, bankStage(gateway_response));
    const paid = p.status === "SUCCESS";
    const c = paid ? paymentCharges({ ...p, gateway_response }) : null;
    const settled = settlementOf({ ...p, gateway_response });
    return [...v, c ? c.transaction_charge : "", c ? c.gst_on_charge : "", c?.charges_paid_by || "", c ? c.total_paid : "", settled ? (settled.settled ? "Yes" : "No") : "", settled ? PAYOUT_NAMES[settled.category] || "" : ""];
  };
  const csv = [head.map(h => cell(h)), ...rows.map(line).map(r => r.map((v, i) => cell(v, i, true)))].map(r => r.join(",")).join("\r\n");
  const filters = ["test", "status", "stage", "category", "cert", "partner", "mode", "min", "max", "q", "by"].filter(k => req.query[k]).map(k => `${k}=${String(req.query[k]).slice(0, 40)}`).join(" ");
  await audit(req, req.admin.username, "report.export", `${r.from}..${r.to} ${rows.length} rows${filters ? ` ${filters}` : ""}`);
  res.set("Content-Type", "text/csv; charset=utf-8");
  const kind = f.options.test === "test" ? "-test" : f.options.test === "all" ? "-with-tests" : "";
  const name = (scope ? `jntugv-${scope.toLowerCase().replace(/_/g, "-")}-payments` : "jntugv-payments") + kind;
  res.set("Content-Disposition", `attachment; filename="${name}-${r.from}-to-${r.to}.csv"`);
  res.send("\ufeff" + csv);
});

/* ---------------------------- API traffic ---------------------------- */

exports.metrics = wrap(async (req, res) => {
  const hours = [24, 168, 720].includes(Number(req.query.hours)) ? Number(req.query.hours) : 24;
  await apiMetrics.flush();
  const since = new Date(Date.now() - hours * 3600000);
  const q = sql => db.sequelize.query(sql, { replacements: [since], type: QueryTypes.SELECT });
  // Buckets as text: an hour as its UTC ISO time, a day as its IST date. Empty hours/days are filled with 0 below.
  const bucket = hours <= 24 ? "DATE_FORMAT(hour, '%Y-%m-%dT%H:00:00.000Z')" : `DATE_FORMAT(CONVERT_TZ(hour, '+00:00', '${IST}'), '%Y-%m-%d')`;
  const [routes, codes, series, partners] = await Promise.all([
    q(`SELECT route, SUM(hits) hits, SUM(CASE WHEN status < 400 THEN hits ELSE 0 END) ok, SUM(CASE WHEN status BETWEEN 400 AND 499 THEN hits ELSE 0 END) client_errors,
         SUM(CASE WHEN status >= 500 THEN hits ELSE 0 END) server_errors, ROUND(SUM(total_ms)/SUM(hits)) avg_ms, MAX(max_ms) max_ms
       FROM api_metrics WHERE hour >= ? GROUP BY route ORDER BY hits DESC`),
    q(`SELECT route, status, code, SUM(hits) hits FROM api_metrics WHERE hour >= ? AND status >= 400 GROUP BY route, status, code ORDER BY hits DESC LIMIT 50`),
    q(`SELECT ${bucket} bucket, SUM(hits) hits, SUM(CASE WHEN status >= 400 THEN hits ELSE 0 END) misses FROM api_metrics WHERE hour >= ? GROUP BY bucket ORDER BY bucket`),
    q(`SELECT partner_id, route, status, code, SUM(hits) hits FROM api_metrics WHERE hour >= ? AND partner_id <> '' GROUP BY partner_id, route, status, code ORDER BY partner_id, hits DESC`),
  ]);
  const num = rows => rows.map(row => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, typeof v === "string" && /^\d+$/.test(v) ? Number(v) : v])));
  res.json({ hours, routes: num(routes), codes: num(codes), series: fillBuckets(num(series), hours), partners: num(partners) });
});

/** Every hour (24 h view) or IST day (7/30 days) of the period, with 0 where nothing was recorded. */
function fillBuckets(series, hours, now = Date.now()) {
  const have = new Map(series.map(r => [String(r.bucket), r]));
  const keys = [];
  if (hours <= 24) {
    const last = new Date(now); last.setUTCMinutes(0, 0, 0);
    for (let i = hours - 1; i >= 0; i -= 1) keys.push(new Date(last.getTime() - i * 3600000).toISOString());
  } else {
    const istDay = t => new Date(t + 5.5 * 3600000).toISOString().slice(0, 10);
    for (let t = now - hours * 3600000; istDay(t) <= istDay(now); t += 86400000) keys.push(istDay(t));
    if (keys.at(-1) !== istDay(now)) keys.push(istDay(now));
  }
  return [...new Set(keys)].map(k => have.get(k) || { bucket: k, hits: 0, misses: 0 });
}
exports._fillBuckets = fillBuckets;

/**
 * One bar of the traffic chart, for the audit: GET /metrics/bucket?span=hour&at=<UTC ISO hour> or span=day&at=YYYY-MM-DD (IST).
 * Every route/partner/status/code of that period with counts and timings, and the requested address of each miss.
 */
exports.metricsBucket = wrap(async (req, res) => {
  const span = req.query.span === "day" ? "day" : "hour";
  const at = String(req.query.at || "");
  let from;
  if (span === "day") from = /^\d{4}-\d{2}-\d{2}$/.test(at) ? new Date(`${at}T00:00:00${IST}`) : new Date(NaN);
  else { from = new Date(at); if (!Number.isNaN(from.getTime())) from.setUTCMinutes(0, 0, 0); }
  if (Number.isNaN(from.getTime())) return res.status(400).json({ error: "Choose an hour or a day.", code: "VALIDATION_ERROR" });
  const to = new Date(from.getTime() + (span === "day" ? 86400000 : 3600000));
  await apiMetrics.flush();
  const q = (sql, replacements = [from, to]) => db.sequelize.query(sql, { replacements, type: QueryTypes.SELECT });
  const [routes, addresses, first] = await Promise.all([
    q(`SELECT route, partner_id, status, code, SUM(hits) hits, ROUND(SUM(total_ms)/SUM(hits)) avg_ms, MAX(max_ms) max_ms
       FROM api_metrics WHERE hour >= ? AND hour < ? GROUP BY route, partner_id, status, code ORDER BY hits DESC`),
    q(`SELECT method, path, route, partner_id, status, code, SUM(hits) hits
       FROM api_misses WHERE hour >= ? AND hour < ? GROUP BY method, path, route, partner_id, status, code ORDER BY hits DESC, path LIMIT 300`),
    q("SELECT MIN(hour) first FROM api_misses", []),
  ]);
  const num = rows => rows.map(row => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, typeof v === "string" && /^\d+$/.test(v) ? Number(v) : v])));
  res.json({ span, from, to, routes: num(routes), addresses: num(addresses), addressesSince: first[0]?.first || null });
});

/* ---------------------------- partners ---------------------------- */

exports.partners = wrap(async (req, res) => {
  const since = new Date(Date.now() - 7 * 86400000);
  const [traffic, orders, lastOrders] = await Promise.all([
    db.sequelize.query(`SELECT partner_id, SUM(hits) hits, SUM(CASE WHEN status < 400 THEN hits ELSE 0 END) ok, SUM(CASE WHEN code LIKE 'PARTNER\\_%' THEN hits ELSE 0 END) auth_failures, MAX(hour) last_hour
      FROM api_metrics WHERE hour >= ? AND partner_id <> '' GROUP BY partner_id`, { replacements: [since], type: QueryTypes.SELECT }),
    db.sequelize.query(`SELECT partner_id, status, is_test, COUNT(*) n, SUM(amount) amount FROM payments WHERE partner_id IS NOT NULL AND createdAt >= ? GROUP BY partner_id, status, is_test`,
      { replacements: [since], type: QueryTypes.SELECT }),
    db.sequelize.query(`SELECT partner_id, MAX(createdAt) last_order, MAX(CASE WHEN status='SUCCESS' AND is_test = 0 THEN updatedAt END) last_paid FROM payments WHERE partner_id IS NOT NULL GROUP BY partner_id`,
      { type: QueryTypes.SELECT }),
  ]);
  const keyInfo = list => list.map((k, i) => ({ kid: k.kid, slot: i === 0 ? "current" : "next" }));
  let pay = { sign: [], enc: [] };
  try { const k = payKeys(); pay = { sign: keyInfo(k.sign), enc: keyInfo(k.enc) }; } catch { /* reported as missing */ }
  const partners = Object.entries(PARTNERS).map(([id, p]) => {
    let cfg = null, keyError = null;
    try { cfg = partnerConfig(id); } catch (err) { keyError = err.message; }
    const t = traffic.find(x => x.partner_id === id) || {};
    const all = orders.filter(x => x.partner_id === id);
    const o = all.filter(x => !Number(x.is_test)), tested = all.filter(x => Number(x.is_test));
    const byStatus = rows => rows.reduce((m, x) => ({ ...m, [x.status]: (m[x.status] || 0) + Number(x.n) }), {});
    const last = lastOrders.find(x => x.partner_id === id) || {};
    return {
      id, name: p.name, categories: p.categories,
      returnOrigin: cfg?.returnOrigin || (process.env[p.returnOriginEnv] || p.defaultReturnOrigin),
      connected: Boolean(cfg), keyError,
      keys: cfg ? { sign: keyInfo(cfg.keys.sign), enc: keyInfo(cfg.keys.enc) } : null,
      week: {
        requests: Number(t.hits || 0), ok: Number(t.ok || 0), authFailures: Number(t.auth_failures || 0), lastSeen: t.last_hour || null,
        orders: byStatus(o),
        paidAmount: Number(o.find(x => x.status === "SUCCESS")?.amount || 0),
        tests: { orders: byStatus(tested), paidAmount: Number(tested.find(x => x.status === "SUCCESS")?.amount || 0) },
      },
      lastOrder: last.last_order || null, lastPaid: last.last_paid || null,
      // Network allowlist: which server addresses may call for this partner, and where recent calls came from.
      network: partnerSource.describe(id),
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
    announcement: await maintenance.storedAnnouncement(), announcementLive: maintenance.announcement(),
    contacts: Object.fromEntries((await db.sequelize.query("SELECT group_name, COUNT(*) n FROM notification_contacts WHERE active = 1 GROUP BY group_name", { type: QueryTypes.SELECT })).map(x => [x.group_name, Number(x.n)])),
    windows: windows.map(w => ({ ...w, notices_sent: JSON.parse(w.notices_sent || "[]"), mails: sent.filter(s => s.window_id === w.id).map(s => ({ notice: s.notice, status: s.status, count: Number(s.n) })) })),
  });
});

const toggleSchema = z.object({ on: z.boolean(), message: z.string().trim().max(500).optional() });

exports.setMaintenance = wrap(async (req, res) => {
  const parsed = toggleSchema.safeParse(req.body);
  if (!parsed.success) return bad(res, "Send { on: true|false, message }.");
  const before = maintenance.current();
  const wasOn = before.active && before.source === "manual";
  const state = await maintenance.setManual(parsed.data.on, parsed.data.message, req.admin.username);
  const editing = parsed.data.on && wasOn;
  await audit(req, req.admin.username, parsed.data.on ? (editing ? "maintenance.message" : "maintenance.on") : "maintenance.off", parsed.data.message || null);
  res.json({ current: state });
});

const announcementSchema = z.object({
  on: z.boolean(),
  title: z.string().trim().max(80).optional().nullable(),
  message: z.string().trim().max(500).optional(),
  tone: z.enum(["info", "warning"]).default("info"),
  starts_at: z.coerce.date().optional().nullable(),
  until: z.coerce.date().optional().nullable(),
}).refine(a => !a.on || (a.message && a.message.length >= 10), { message: "Write a message of at least 10 characters.", path: ["message"] })
  .refine(a => !a.on || !a.until || a.until > Date.now(), { message: "The end must be in the future.", path: ["until"] })
  .refine(a => !a.starts_at || !a.until || a.until > a.starts_at, { message: "The end must be after the start.", path: ["until"] });

// Portal announcement: an information banner on the public site; payments stay open.
exports.setAnnouncement = wrap(async (req, res) => {
  const parsed = announcementSchema.safeParse(req.body);
  if (!parsed.success) return bad(res, parsed.error.issues[0]?.message || "Invalid announcement.");
  const a = parsed.data;
  const value = a.on ? { on: true, title: a.title || null, message: a.message, tone: a.tone,
    starts_at: a.starts_at ? a.starts_at.toISOString() : null, until: a.until ? a.until.toISOString() : null } : { on: false };
  const stored = await maintenance.setAnnouncement(value, req.admin.username);
  await audit(req, req.admin.username, a.on ? "announcement.on" : "announcement.off", a.on ? `${a.tone} ${a.message}` : null);
  res.json({ announcement: stored, live: maintenance.announcement() });
});

const windowFields = {
  title: z.string().trim().min(3).max(150),
  message: z.string().trim().min(10).max(2000),
  starts_at: z.coerce.date(),
  ends_at: z.coerce.date(),
  audiences: z.array(z.enum(["PARTNER", "STAFF", "STUDENTS"])).max(3).default(["PARTNER", "STAFF", "STUDENTS"]),
  reminders: z.array(z.number().int().min(5).max(10080)).max(4).default([1440, 60]),
};
const windowSchema = z.object(windowFields).refine(w => w.ends_at > w.starts_at, { message: "End must be after start.", path: ["ends_at"] })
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

// Change a window. Before it starts: anything. While it runs: title, message and the end (not the start).
// notify: mail an update to everyone already told about it.
const windowUpdate = z.object({
  title: windowFields.title.optional(), message: windowFields.message.optional(),
  starts_at: z.coerce.date().optional(), ends_at: z.coerce.date().optional(),
  audiences: z.array(z.enum(["PARTNER", "STAFF", "STUDENTS"])).min(1).max(3).optional(), reminders: z.array(z.number().int().min(5).max(10080)).max(4).optional(),
  notify: z.boolean().default(false),
});

exports.updateWindow = wrap(async (req, res) => {
  const win = await db.MaintenanceWindow.findByPk(Number(req.params.id), { raw: true });
  if (!win || !["SCHEDULED", "ACTIVE"].includes(win.status)) return res.status(404).json({ error: "No open window with that number.", code: "NOT_FOUND" });
  const parsed = windowUpdate.safeParse(req.body);
  if (!parsed.success) return bad(res, parsed.error.issues[0]?.message || "Invalid change.");
  const u = parsed.data;
  const running = win.status === "ACTIVE";
  const startMoved = u.starts_at && u.starts_at.getTime() !== new Date(win.starts_at).getTime();
  if (running && (startMoved || u.audiences || u.reminders)) {
    return bad(res, "A running window can change only its title, message and end.");
  }
  const starts = running ? new Date(win.starts_at) : (u.starts_at || new Date(win.starts_at));
  const ends = u.ends_at || new Date(win.ends_at);
  if (!(ends > starts)) return bad(res, "End must be after start.");
  if (ends - starts > 3 * 86400000) return bad(res, "A window may last at most 3 days.");
  if (ends <= new Date()) return bad(res, "End must be in the future. To end it now, use End now.");
  if (!running && starts < Date.now() - 5 * 60000) return bad(res, "Start must be in the future.");
  const overlap = await db.MaintenanceWindow.count({ where: { id: { [Op.ne]: win.id }, status: { [Op.in]: ["SCHEDULED", "ACTIVE"] }, starts_at: { [Op.lt]: ends }, ends_at: { [Op.gt]: starts } } });
  if (overlap) return bad(res, "This overlaps another scheduled window.");
  const change = {
    ...(u.title ? { title: u.title } : {}), ...(u.message ? { message: u.message } : {}),
    starts_at: starts, ends_at: ends,
    ...(u.audiences ? { audiences: u.audiences.join(",") } : {}), ...(u.reminders ? { reminders: [...new Set(u.reminders)].join(",") } : {}),
  };
  // A new start time: reminders are worked out again from it.
  let sent = maintenance.sentList(win);
  if (!running && starts.getTime() !== new Date(win.starts_at).getTime()) sent = sent.filter(n => !n.startsWith("remind-"));
  const updates = sent.filter(n => n.startsWith("update-")).length;
  const told = sent.includes("announce") || sent.includes("start");
  if (u.notify && told) sent.push(`update-${updates + 1}`);
  await db.MaintenanceWindow.update({ ...change, notices_sent: JSON.stringify(sent) }, { where: { id: win.id } });
  const fresh = await db.MaintenanceWindow.findByPk(win.id, { raw: true });
  let mailed = null;
  if (u.notify && told) mailed = await maintenance.sendNotice(fresh, `update-${updates + 1}`);
  await maintenance.refresh();
  const what = Object.keys(u).filter(k => k !== "notify").join(", ");
  await audit(req, req.admin.username, "maintenance.window.update", `#${win.id} ${fresh.title}: ${what || "no change"}${mailed ? ` (update mailed: ${mailed.SENT} sent)` : ""}`);
  res.json({ window: fresh, mailed });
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
  res.json({ smtp: await mailer.verify() });
});

const pageOf = z.object({ page: z.coerce.number().int().min(1).max(10000).default(1), size: z.coerce.number().int().min(10).max(200).default(50) });
const dayRange = query => {
  const day = /^\d{4}-\d{2}-\d{2}$/;
  const out = {};
  if (day.test(query.from || "")) out[Op.gte] = new Date(`${query.from}T00:00:00${IST}`);
  if (day.test(query.to || "")) out[Op.lte] = new Date(`${query.to}T23:59:59.999${IST}`);
  return Object.getOwnPropertySymbols(out).length ? out : null;
};
const likeOf = q => `%${String(q).trim().slice(0, 64).replace(/[%_\\]/g, "\\$&")}%`;

// Mail log, filtered and paged. Student addresses are masked.
exports.mailLog = wrap(async (req, res) => {
  const { page, size } = pageOf.parse({ page: req.query.page || undefined, size: req.query.size || undefined });
  const where = {};
  if (["SENT", "FAILED", "SKIPPED"].includes(req.query.status)) where.status = req.query.status;
  if (["PARTNER", "STAFF", "STUDENT", "TEST", "ADMIN"].includes(req.query.audience)) where.audience = req.query.audience;
  if (/^[a-z0-9-]{2,32}$/.test(req.query.notice || "")) where.notice = req.query.notice.endsWith("-") ? { [Op.like]: `${req.query.notice}%` } : req.query.notice;
  if (/^\d{1,9}$/.test(req.query.window || "")) where.window_id = Number(req.query.window);
  const dates = dayRange(req.query);
  if (dates) where.createdAt = dates;
  if (req.query.q) where.recipient = { [Op.like]: likeOf(req.query.q) };
  const [{ rows, count }, totals] = await Promise.all([
    db.MailLog.findAndCountAll({ where, order: [["createdAt", "DESC"]], limit: size, offset: (page - 1) * size, raw: true }),
    db.MailLog.findAll({ where, group: ["status"], attributes: ["status", [db.sequelize.fn("COUNT", "*"), "n"]], raw: true }),
  ]);
  res.json({ total: count, page, size, totals: Object.fromEntries(totals.map(t => [t.status, Number(t.n)])),
    log: rows.map(l => ({ ...l, recipient: l.audience === "STUDENT" ? maskEmail(l.recipient) : l.recipient })) });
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

// Audit log: who did what in the panel. Filters: user, action (prefix), text, dates. CSV with format=csv.
exports.auditLog = wrap(async (req, res) => {
  const csv = req.query.format === "csv";
  const { page, size } = pageOf.parse({ page: req.query.page || undefined, size: req.query.size || undefined });
  const where = {};
  if (/^[\w.@-]{1,64}$/.test(req.query.user || "")) where.username = req.query.user;
  // "maintenance." = the group: maintenance and every maintenance.* action.
  const action = req.query.action || "";
  if (/^[a-z.]{2,64}$/.test(action)) where.action = action.endsWith(".") ? { [Op.or]: [{ [Op.eq]: action.slice(0, -1) }, { [Op.like]: `${action}%` }] } : action;
  const dates = dayRange(req.query);
  if (dates) where.createdAt = dates;
  if (req.query.q) where.detail = { [Op.like]: likeOf(req.query.q) };
  if (csv) {
    const rows = await db.AdminAudit.findAll({ where, order: [["createdAt", "DESC"]], limit: 20000, raw: true });
    const cell = v => {
      let t = v instanceof Date ? new Date(v.getTime() + 5.5 * 3600000).toISOString().replace("T", " ").slice(0, 19) : String(v ?? "");
      if (/^[=+\-@\t\r]/.test(t)) t = "'" + t;
      return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
    };
    const lines = [["Time (IST)", "User", "Action", "Detail", "Address"], ...rows.map(e => [e.createdAt, e.username, e.action, e.detail, e.ip])];
    await audit(req, req.admin.username, "audit.export", `${rows.length} rows`);
    res.set("Content-Type", "text/csv; charset=utf-8");
    res.set("Content-Disposition", `attachment; filename="jntugv-admin-audit-${new Date().toISOString().slice(0, 10)}.csv"`);
    return res.send("\ufeff" + lines.map(l => l.map(cell).join(",")).join("\r\n"));
  }
  const [{ rows, count }, users, actions] = await Promise.all([
    db.AdminAudit.findAndCountAll({ where, order: [["createdAt", "DESC"]], limit: size, offset: (page - 1) * size, raw: true }),
    db.AdminAudit.findAll({ attributes: [[db.sequelize.fn("DISTINCT", db.sequelize.col("username")), "u"]], raw: true }),
    db.AdminAudit.findAll({ attributes: ["action", [db.sequelize.fn("COUNT", "*"), "n"]], group: ["action"], raw: true }),
  ]);
  res.json({ total: count, page, size, entries: rows,
    users: users.map(x => x.u).filter(Boolean).sort(),
    actions: actions.map(a => ({ action: a.action, count: Number(a.n) })).sort((a, b) => a.action.localeCompare(b.action)) });
});

// Recent application events (since the last restart), with personal fields hidden. Admins only.
exports.systemLog = wrap(async (req, res) => {
  const level = ["error", "warn", "info"].includes(req.query.level) ? req.query.level : "warn";
  const event = /^[a-z_.]{1,80}$/.test(req.query.event || "") ? req.query.event : "";
  const before = /^\d{1,12}$/.test(req.query.before || "") ? Number(req.query.before) : null;
  const events = logBuffer.query({ level, event, q: String(req.query.q || "").slice(0, 64), limit: 200, before });
  res.json({ level, events, summary: logBuffer.summary(), startedAt: new Date(Date.now() - process.uptime() * 1000).toISOString() });
});
