// Closes payments that were started but never finished, and keeps the payments table small.
// Policy: docs/payment-lifecycle-policy.md.
//
// Every run (default every 5 minutes, one run at a time, a small batch per run):
//   1. INITIATED orders older than OPEN_MINUTES (checkout link 15 min + grace) are checked with SBI.
//      SBI has a record  -> its status is applied (SUCCESS / FAILED / CANCELLED / PENDING).
//      "No Records Found" -> EXPIRED (the student never paid: went back, closed the tab, or left).
//      SBI unreachable   -> left as it is and tried again on a later run.
//   2. PENDING orders are re-checked with SBI until PENDING_DAYS old; after that they are logged
//      for manual reconciliation with SBI (never closed automatically).
//   3. SUCCESS orders not yet paid out (SBI stage Payment Successful / In Clearing / Hold / Sighted / Transaction
//      Settled) are re-checked once every CLEARANCE_RECHECK_HOURS until CLEARANCE_DAYS old, so the admin panel shows
//      when SBI has paid them out (Transaction Paid Out). The payment stays SUCCESS throughout.
//   4. Optional: CANCELLED / EXPIRED orders that never reached SBI are deleted after
//      ABANDONED_ORDER_RETENTION_DAYS (unset = keep for ever). Paid, failed, pending and refunded
//      orders are never deleted.
const { Op, literal } = require("sequelize");
const db = require("../models");
const paymentService = require("./paymentService");
const { PAID_OUT_DESCRIPTIONS } = require("../utils/sbiStatus");
const logger = require("../utils/logger");

const Payment = db.Payment;
const DETAIL_MODELS = ["ExamFeeDetail", "CertificateFeeDetail", "PhdFeeDetail", "AdmissionFeeDetail", "AffiliationFeeDetail"];

const settings = (env = process.env) => ({
  intervalMinutes: positive(env.PAYMENT_SWEEP_INTERVAL_MINUTES, 5),
  batch: positive(env.PAYMENT_SWEEP_BATCH, 25),
  openMinutes: Math.max(positive(env.PAYMENT_OPEN_MINUTES, 30), 20), // never before the 15-minute link expires
  pendingDays: positive(env.PAYMENT_PENDING_RECHECK_DAYS, 7),
  // PAYMENT_CLEARANCE_DAYS=off stops following paid orders to settlement.
  clearanceDays: env.PAYMENT_CLEARANCE_DAYS === "off" ? 0 : positive(env.PAYMENT_CLEARANCE_DAYS, 10),
  // Every 2 hours by default, so the panel and reconciliation follow SBI's stage within hours, not a day later.
  clearanceHours: positive(env.PAYMENT_CLEARANCE_RECHECK_HOURS, 2),
  retentionDays: env.ABANDONED_ORDER_RETENTION_DAYS ? Math.max(positive(env.ABANDONED_ORDER_RETENTION_DAYS, 0), 30) : null,
  pauseMs: env.PAYMENT_SWEEP_PAUSE_MS === undefined ? 1000 : Number(env.PAYMENT_SWEEP_PAUSE_MS),
  retryMinutes: 60,
});

function positive(value, fallback) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const lastTried = new Map(); // merchantTxnId -> time of the last failed SBI check (skip for retryMinutes)

async function runOnce({ now = Date.now(), env = process.env } = {}) {
  const cfg = settings(env);
  const counts = { checked: 0, expired: 0, updated: 0, errors: 0, purged: 0, stalePending: 0, clearance: 0 };
  for (const [id, at] of lastTried) if (now - at > cfg.retryMinutes * 60000) lastTried.delete(id);

  const openBefore = new Date(now - cfg.openMinutes * 60000);
  const pendingSince = new Date(now - cfg.pendingDays * 86400000);
  const candidates = await Payment.findAll({
    where: {
      [Op.or]: [
        { status: "INITIATED", createdAt: { [Op.lt]: openBefore } },
        { status: "PENDING", updatedAt: { [Op.lt]: openBefore }, createdAt: { [Op.gte]: pendingSince } },
      ],
      ...(lastTried.size ? { merchantTxnId: { [Op.notIn]: [...lastTried.keys()] } } : {}),
    },
    attributes: ["merchantTxnId", "status"],
    order: [["createdAt", "ASC"]],
    limit: cfg.batch,
    raw: true,
  });

  // Paid but not settled yet: follow SBI's clearance stage (one check per order every clearanceHours).
  if (cfg.clearanceDays) {
    const stage = "CASE WHEN JSON_VALID(gateway_response) THEN COALESCE(JSON_UNQUOTE(JSON_EXTRACT(gateway_response, '$.statusDescription')), '') ELSE '' END";
    // Fixed descriptions from utils/sbiStatus.js (letters and spaces only), so they can be quoted directly.
    // Until paid out: "Transaction Settled" still has SBI's payout to come.
    const settled = PAID_OUT_DESCRIPTIONS.filter(d => /^[A-Za-z ]+$/.test(d)).map(d => `'${d}'`).join(", ");
    const unsettled = await Payment.findAll({
      where: {
        status: "SUCCESS",
        createdAt: { [Op.gte]: new Date(now - cfg.clearanceDays * 86400000) },
        updatedAt: { [Op.lt]: new Date(now - cfg.clearanceHours * 3600000) },
        [Op.and]: [literal(`(${stage}) NOT IN (${settled})`)],
        ...(lastTried.size ? { merchantTxnId: { [Op.notIn]: [...lastTried.keys()] } } : {}),
      },
      attributes: ["merchantTxnId", "status"],
      order: [["updatedAt", "ASC"]],
      limit: cfg.batch,
      raw: true,
    });
    for (const order of unsettled || []) candidates.push({ ...order, clearance: true });
  }

  for (const order of candidates) {
    if (counts.checked && cfg.pauseMs > 0) await sleep(cfg.pauseMs); // be gentle with SBI
    counts.checked++;
    try {
      const result = await paymentService.verifyTransactionWithBank(order.merchantTxnId);
      if (order.clearance) {
        counts.clearance++;
        if (result && result.status !== order.status) counts.updated++; // e.g. REFUNDED
        if (!result || result.bankRecord === false) lastTried.set(order.merchantTxnId, now);
      } else if (result?.bankRecord === false && order.status === "INITIATED") {
        const [changed] = await Payment.update({ status: "EXPIRED" },
          { where: { merchantTxnId: order.merchantTxnId, status: "INITIATED" } });
        counts.expired += changed;
      } else if (result && result.status !== order.status) {
        counts.updated++;
      } else {
        lastTried.set(order.merchantTxnId, now); // unchanged: look again after retryMinutes
      }
    } catch (err) {
      counts.errors++;
      lastTried.set(order.merchantTxnId, now);
      logger.warn("payment.sweep.check_failed", { errorName: err.name });
    }
  }

  counts.stalePending = await Payment.count({ where: { status: "PENDING", createdAt: { [Op.lt]: pendingSince } } });
  if (cfg.retentionDays) counts.purged = await purgeAbandoned(new Date(now - cfg.retentionDays * 86400000));

  if (counts.checked || counts.purged || counts.stalePending) logger.info("payment.sweep.completed", counts);
  return counts;
}

// Deletes CANCELLED / EXPIRED orders that never reached SBI (no ATRN), with their fee-detail rows.
async function purgeAbandoned(before) {
  const rows = await Payment.findAll({
    where: { status: { [Op.in]: ["CANCELLED", "EXPIRED"] }, bankTxnId: null, updatedAt: { [Op.lt]: before } },
    attributes: ["transaction_id"],
    limit: 500,
    raw: true,
  });
  if (!rows.length) return 0;
  const ids = rows.map(r => r.transaction_id);
  return db.sequelize.transaction(async transaction => {
    for (const name of DETAIL_MODELS) {
      if (db[name]) await db[name].destroy({ where: { paymentId: { [Op.in]: ids } }, transaction });
    }
    return Payment.destroy({
      where: { transaction_id: { [Op.in]: ids }, status: { [Op.in]: ["CANCELLED", "EXPIRED"] }, bankTxnId: null },
      transaction,
    });
  });
}

let timer = null;
let running = false;

function start(env = process.env) {
  if (timer || env.PAYMENT_SWEEP === "off") return;
  const { intervalMinutes } = settings(env);
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await runOnce({ env });
    } catch (err) {
      logger.error("payment.sweep.failed", { errorName: err.name, errorCode: err.code });
    } finally {
      running = false;
    }
  };
  setTimeout(tick, 60000).unref();
  timer = setInterval(tick, intervalMinutes * 60000);
  timer.unref();
  logger.info("payment.sweep.started", { intervalMinutes });
}

module.exports = { runOnce, start, settings, purgeAbandoned };
