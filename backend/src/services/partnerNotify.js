// Server-to-server payment notification to partner portals, with retries.
//
// The student's browser carries the signed result back to the partner (return_url?result=). If the partner's
// server is down, or the student closes the tab, that result is lost. So, for every partner order that reaches
// a final status (SUCCESS, FAILED, EXPIRED), this portal also POSTs the same signed, encrypted result to the
// partner's own server, and keeps trying until the partner answers 2xx:
//
//   PARTNER_<ID>_NOTIFY_URL=https://exams.jntugv.edu.in/api/epay/notify     HTTPS only; unset = off for that partner
//
//   POST <notify URL>
//   Content-Type: application/jose
//   X-Partner-Notification-Id: <id>        same id on every retry of one notification
//   body = JWE( JWS( { iss: "pay.jntugv.edu.in", aud: <partner ID>, iat, exp, jti, purpose: "notification",
//                      data: { ...the same fields as the browser result... } } ) )
//
// The partner decrypts and verifies it exactly like the browser result (docs/partner-integration.md), records
// it keyed by merchantTxnId + status (a retry may arrive after it was already processed), and answers 2xx.
// Any other answer, a redirect, or no answer within 10 seconds is retried after 1, 5, 15 and 30 minutes, then
// 1, 2, 4, 8 and 12 hours (about 28 hours in all); then it is given up and logged (partner.notify.gave_up).
// The partner can always fetch the result itself with the signed status check.
const { Op } = require("sequelize");
const db = require("../models");
const logger = require("../utils/logger");
const { partnerConfig, sealForPartner, resultData, notifyUrl, RESULT_LIFETIME_SECONDS } = require("../utils/partnerAuth");
const { partnerResult } = require("../utils/partnerResult");

const FINAL = ["SUCCESS", "FAILED", "EXPIRED"];
const RETRY_MINUTES = [1, 5, 15, 30, 60, 120, 240, 480, 720];
const TIMEOUT_MS = 10000;

const settings = (env = process.env) => {
  const positive = (v, d) => { const n = Number.parseInt(v, 10); return Number.isFinite(n) && n > 0 ? n : d; };
  return {
    lookbackHours: positive(env.PARTNER_NOTIFY_LOOKBACK_HOURS, 24), // orders that became final this recently
    batch: positive(env.PARTNER_NOTIFY_BATCH, 25),
  };
};

/** Partners with a valid notification address: { id: url }. */
function enabledPartners(env = process.env) {
  const out = {};
  for (const id of Object.keys(require("../utils/partnerAuth").PARTNERS)) {
    const url = notifyUrl({ id }, env);
    if (url) out[id] = url;
  }
  return out;
}

/** Adds a notification for each recent final partner order that has none yet for its status. */
async function enqueue({ now = Date.now(), env = process.env } = {}) {
  const partners = Object.keys(enabledPartners(env));
  if (!partners.length) return 0;
  const { lookbackHours, batch } = settings(env);
  const orders = await db.Payment.findAll({
    where: { partner_id: { [Op.in]: partners }, status: { [Op.in]: FINAL }, updatedAt: { [Op.gte]: new Date(now - lookbackHours * 3600000) } },
    attributes: ["merchantTxnId", "partner_id", "status"],
    order: [["updatedAt", "ASC"]],
    limit: batch * 4,
  });
  if (!orders.length) return 0;
  const existing = await db.PartnerNotification.findAll({
    where: { merchantTxnId: { [Op.in]: orders.map(o => o.merchantTxnId) } },
    attributes: ["merchantTxnId", "order_status"],
  });
  const have = new Set(existing.map(n => `${n.merchantTxnId}|${n.order_status}`));
  const rows = orders.filter(o => !have.has(`${o.merchantTxnId}|${o.status}`))
    .map(o => ({ merchantTxnId: o.merchantTxnId, partner_id: o.partner_id, order_status: o.status, next_attempt_at: new Date(now) }));
  if (rows.length) await db.PartnerNotification.bulkCreate(rows, { ignoreDuplicates: true });
  return rows.length;
}

const nextAttempt = (attempts, now) => attempts > RETRY_MINUTES.length ? null : new Date(now + RETRY_MINUTES[attempts - 1] * 60000);

/** One delivery attempt. Returns "delivered", "retry", "gave_up" or "superseded". */
async function deliver(note, { now = Date.now(), env = process.env, fetchImpl = globalThis.fetch } = {}) {
  const order = await db.Payment.findOne({ where: { merchantTxnId: note.merchantTxnId } });
  const partner = order && partnerConfig(note.partner_id);
  const url = partner && notifyUrl(partner, env);
  if (!order || order.status !== note.order_status) {
    // The order moved on (e.g. a late SUCCESS after EXPIRED): its new status gets its own notification.
    await note.update({ gave_up_at: new Date(now), last_error: "superseded: order status is now " + (order ? order.status : "missing") });
    return "superseded";
  }
  if (!url) {
    // Notifications switched off, or the partner's keys removed: try again later, without counting an attempt.
    await note.update({ next_attempt_at: new Date(now + 15 * 60000), last_error: partner ? "notify URL not set" : "partner switched off" });
    return "retry";
  }
  const attempts = note.attempts + 1;
  let httpStatus = null, error = null;
  try {
    const body = await sealForPartner(partner, "notification", { data: resultData(partnerResult(order)) }, { lifetime: RESULT_LIFETIME_SECONDS, now });
    const res = await fetchImpl(url, {
      method: "POST",
      headers: { "Content-Type": "application/jose", "X-Partner-Notification-Id": String(note.id), "User-Agent": "pay.jntugv.edu.in notifier" },
      body,
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    httpStatus = res.status;
    if (res.status >= 200 && res.status < 300) {
      await note.update({ attempts, last_http_status: httpStatus, last_error: null, delivered_at: new Date(now) });
      logger.info("partner.notify.delivered", { partner: note.partner_id, merchantTxnId: note.merchantTxnId, status: note.order_status, attempts });
      return "delivered";
    }
    error = `HTTP ${res.status}`;
  } catch (err) {
    error = (err.name === "TimeoutError" ? "timeout" : err.code || err.name || "error").toString().slice(0, 255);
  }
  const next = nextAttempt(attempts, now);
  if (!next) {
    await note.update({ attempts, last_http_status: httpStatus, last_error: error, gave_up_at: new Date(now) });
    logger.error("partner.notify.gave_up", { partner: note.partner_id, merchantTxnId: note.merchantTxnId, status: note.order_status, attempts, error });
    return "gave_up";
  }
  await note.update({ attempts, last_http_status: httpStatus, last_error: error, next_attempt_at: next });
  logger.warn("partner.notify.failed", { partner: note.partner_id, merchantTxnId: note.merchantTxnId, status: note.order_status, attempts, error, retryAt: next.toISOString() });
  return "retry";
}

/** Enqueues new results, then delivers what is due. */
async function runOnce(options = {}) {
  const now = options.now || Date.now();
  const env = options.env || process.env;
  const counts = { queued: await enqueue({ now, env }), delivered: 0, retry: 0, gave_up: 0, superseded: 0 };
  const due = await db.PartnerNotification.findAll({
    where: { delivered_at: null, gave_up_at: null, next_attempt_at: { [Op.lte]: new Date(now) } },
    order: [["next_attempt_at", "ASC"]],
    limit: settings(env).batch,
  });
  for (const note of due) counts[await deliver(note, { ...options, now, env })] += 1;
  return counts;
}

let timer = null;
let running = false;
function start(env = process.env) {
  if (timer || !Object.keys(enabledPartners(env)).length) {
    if (!timer) logger.info("partner.notify.off", { reason: "no PARTNER_<ID>_NOTIFY_URL set" });
    return;
  }
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const counts = await runOnce();
      if (counts.queued || counts.delivered || counts.retry || counts.gave_up) logger.info("partner.notify.run", counts);
    } catch (err) {
      logger.error("partner.notify.run_failed", { errorName: err.name, errorCode: err.code });
    } finally {
      running = false;
    }
  };
  logger.info("partner.notify.started", { partners: Object.keys(enabledPartners(env)) });
  timer = setInterval(tick, 60000);
  timer.unref();
  setTimeout(tick, 30000).unref();
}

module.exports = { runOnce, enqueue, deliver, start, enabledPartners, nextAttempt, settings, RETRY_MINUTES, FINAL };
