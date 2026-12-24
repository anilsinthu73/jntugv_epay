// Payment confirmation mail to the payer, from the support mailbox (support.epay@jntugv.edu.in, mailer.js).
//
// Every order that reaches SUCCESS, by whatever path (SBI's callback, the student's return, the sweep's
// re-check, an admin re-check), gets one mail to the email address on the order, with the payment details
// and where to raise an issue. It carries no link that opens anything: it is the payer's own proof of payment.
// Replies go to the support mailbox. Partner test payments are mailed too, marked [TEST].
//
//   PAYER_MAIL_SINCE=2026-12-24T14:30:00Z   on, for orders created from this time; unset or invalid = off
//   PAYER_MAIL_MAX_AGE_DAYS=10             orders older than this are not mailed (late PENDING -> SUCCESS)
//   PAYER_MAIL_BATCH=25                    mails per minute at most
//
// A failed send is retried after 5, 30 and 120 minutes, then marked FAILED; a mail server that refuses the
// address (5xx) is FAILED at once. Orders without a valid email are SKIPPED (no_email). Mail is off without SMTP.
const { Op } = require("sequelize");
const db = require("../models");
const logger = require("../utils/logger");
const mailer = require("./mailer");
const { paymentCharges, paidAt } = require("../utils/charges");

const RETRY_MINUTES = [5, 30, 120];
const VALID_EMAIL = /^[^\s@,;:<>"'()[\]\\]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*\.[A-Za-z]{2,}$/;

const CATEGORY_LABELS = {
  UNIVERSITY_EXAMINATION: "University examination fee",
  CERTIFICATE: "University certificate fee",
  PHD_FEE: "Ph.D. fee",
  ADMISSION: "Admission fee",
  AFFILIATION: "College affiliation fee",
  PGCP_COURSE: "Certificate course fee",
  HOSTEL_FEE: "Hostel fee",
  OTHER_FEE: "Challan / miscellaneous fee",
  PROGRAMME: "Programme fee",
  SPECIAL_SUPPLEMENTARY: "Special supplementary examination fee",
};
const categoryLabel = c => CATEGORY_LABELS[c] || String(c || "University fee").replace(/_/g, " ").toLowerCase().replace(/^./, s => s.toUpperCase());

function settings(env = process.env) {
  const positive = (v, d) => { const n = Number.parseInt(v, 10); return Number.isFinite(n) && n > 0 ? n : d; };
  const since = Date.parse(env.PAYER_MAIL_SINCE || "");
  return {
    since: Number.isFinite(since) ? since : null,
    maxAgeDays: positive(env.PAYER_MAIL_MAX_AGE_DAYS, 10),
    batch: positive(env.PAYER_MAIL_BATCH, 25),
  };
}

const enabled = (env = process.env) => settings(env).since !== null && mailer.enabled(env);
const validEmail = e => typeof e === "string" && e.length <= 100 && VALID_EMAIL.test(e.trim());

const rupees = v => "₹" + Number(v).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "24 Dec 2026, 7:35 pm IST" from SBI's transaction time (India time), else from the order's last change. */
function paidOn(order) {
  const sbi = paidAt(order);
  const m = sbi && /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(sbi);
  const when = m ? new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00+05:30`) : new Date(order.updatedAt || Date.now());
  return when.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) + " IST";
}

/** The mail for one paid order: { subject, text, html }. */
function buildMessage(order, env = process.env) {
  const test = Boolean(Number(order.is_test));
  const { PARTNERS } = require("../utils/partnerAuth");
  const partner = order.partner_id && Object.hasOwn(PARTNERS, order.partner_id) ? PARTNERS[order.partner_id] : null;
  const charges = paymentCharges(order);
  const what = categoryLabel(order.payment_category);
  const remarks = String(order.remarks || "").replace(/^\[TEST[^\]]*\]\s*/, "").trim();
  const support = mailer.supportEmail(env);

  const amountLine = charges.charges_paid_by === "STUDENT"
    ? `${rupees(charges.total_paid)} (fee ${rupees(order.amount)} + transaction charges ${rupees(charges.total_charges)} incl. GST)`
    : rupees(order.amount);
  const rows = [
    ["Amount paid", amountLine],
    ["Paid for", remarks ? `${what} – ${remarks}` : what],
    ["Roll number", order.student_roll],
    ["Order reference", order.merchantTxnId],
    ["SBI ePay reference", order.bankTxnId],
    ["Payment mode", order.payment_mode],
    ["Paid on", paidOn(order)],
    partner && ["Applied through", `${partner.name}${order.partner_ref ? `, reference ${order.partner_ref}` : ""}`],
  ].filter(r => r && r[1]);

  const lead = "We have received your payment to Jawaharlal Nehru Technological University Gurajada, Vizianagaram (JNTU-GV).";
  const testNote = test ? "This was a TEST payment for the portal pilot. It does not pay any fee." : null;
  const next = partner
    ? `The ${partner.name} is told about this payment automatically. If your application there does not show as paid within an hour, contact that portal first.`
    : "Keep this email as your proof of payment.";
  const help = [
    "About your application, certificate or result: the section or portal you applied through.",
    `About this payment: reply to this email (${support}), quoting the order reference.`,
    "If it is still not resolved: the Registrar, JNTU-GV.",
  ];
  const safety = "The University never asks for your card details, PIN, OTP or UPI PIN. Do not share them with anyone.";
  const auto = "This is an automated message from the JNTU-GV e-Payment Portal.";
  const foot = mailer.footer(env);

  const width = Math.max(...rows.map(r => r[0].length)) + 2;
  const text = [
    `Dear ${order.student_name || "student"},`, "", lead, ...(testNote ? ["", testNote] : []), "",
    "Payment details", ...rows.map(([k, v]) => `  ${(k + ":").padEnd(width)} ${v}`), "",
    next, "", "Need help?", ...help.map((h, i) => `  ${i + 1}. ${h}`), "", safety, auto, "", foot.text,
  ].join("\n");

  const e = mailer.escapeHtml;
  const html = `<div style="font-family:Arial,sans-serif;max-width:560px;color:#14263a">
<p>Dear ${e(order.student_name || "student")},</p>
<p>${e(lead)}</p>
${testNote ? `<p style="background:#fff4d6;border:1px solid #e3c260;padding:8px 10px"><strong>${e(testNote)}</strong></p>` : ""}
<h3 style="margin:18px 0 6px;font-size:15px">Payment details</h3>
<table style="border-collapse:collapse;width:100%;font-size:14px">${rows.map(([k, v]) =>
    `<tr><th scope="row" style="text-align:left;padding:6px 8px;border-bottom:1px solid #e3e8ee;color:#55687a;font-weight:normal;white-space:nowrap;vertical-align:top">${e(k)}</th><td style="padding:6px 8px;border-bottom:1px solid #e3e8ee"><strong>${e(v)}</strong></td></tr>`).join("")}</table>
<p>${e(next)}</p>
<h3 style="margin:18px 0 6px;font-size:15px">Need help?</h3>
<ol style="padding-left:20px;margin:0">${help.map(h => `<li style="margin:3px 0">${e(h)}</li>`).join("")}</ol>
<p style="font-size:13px">${e(safety)}<br>${e(auto)}</p>
${foot.html}</div>`;

  const subject = `[${mailer.BRAND}]${test ? " [TEST]" : ""} Payment received: ${rupees(order.amount)} for ${what}`;
  return { subject, text, html };
}

/** Queues a mail for each recently paid order that has none yet. */
async function enqueue({ now = Date.now(), env = process.env } = {}) {
  const { since, maxAgeDays, batch } = settings(env);
  if (since === null) return 0;
  const from = new Date(Math.max(since, now - maxAgeDays * 86400000));
  const orders = await db.Payment.findAll({
    where: { status: "SUCCESS", createdAt: { [Op.gte]: from } },
    attributes: ["merchantTxnId"], order: [["updatedAt", "ASC"]], limit: batch * 4,
  });
  if (!orders.length) return 0;
  const have = new Set((await db.PayerMail.findAll({
    where: { merchantTxnId: { [Op.in]: orders.map(o => o.merchantTxnId) } }, attributes: ["merchantTxnId"],
  })).map(m => m.merchantTxnId));
  const rows = orders.filter(o => !have.has(o.merchantTxnId))
    .map(o => ({ merchantTxnId: o.merchantTxnId, status: "QUEUED", next_attempt_at: new Date(now) }));
  if (rows.length) await db.PayerMail.bulkCreate(rows, { ignoreDuplicates: true });
  return rows.length;
}

/** One send attempt. Returns "sent", "retry", "failed" or "skipped". Logs never carry the address. */
async function deliver(row, { now = Date.now(), env = process.env, send = mailer.send } = {}) {
  const order = await db.Payment.findOne({ where: { merchantTxnId: row.merchantTxnId } });
  const skip = async reason => {
    await row.update({ status: "SKIPPED", reason, next_attempt_at: null });
    logger.info("payer.mail.skipped", { merchantTxnId: row.merchantTxnId, reason });
    return "skipped";
  };
  if (!order || order.status !== "SUCCESS") return skip("not_success");
  if (!validEmail(order.email)) return skip("no_email");

  const attempts = row.attempts + 1;
  try {
    const result = await send({ to: order.email.trim(), ...buildMessage(order, env) });
    if (result === "SKIPPED") return skip("mail_off");
    await row.update({ status: "SENT", attempts, sent_at: new Date(now), next_attempt_at: null, last_error: null });
    logger.info("payer.mail.sent", { merchantTxnId: row.merchantTxnId, partner: order.partner_id || null, test: Boolean(Number(order.is_test)) });
    return "sent";
  } catch (err) {
    const code = Number(err.responseCode) || null;
    const lastError = String(err.code || err.name || "Error") + (code ? ` ${code}` : "");
    const permanent = code >= 500 && code < 600;
    const giveUp = permanent || attempts > RETRY_MINUTES.length;
    await row.update({
      status: giveUp ? "FAILED" : "QUEUED", reason: giveUp ? (permanent ? "rejected" : "retries") : null, attempts,
      last_error: lastError.slice(0, 255), next_attempt_at: giveUp ? null : new Date(now + RETRY_MINUTES[attempts - 1] * 60000),
    });
    logger.warn(giveUp ? "payer.mail.failed" : "payer.mail.retry", { merchantTxnId: row.merchantTxnId, attempts, errorCode: lastError });
    return giveUp ? "failed" : "retry";
  }
}

async function runOnce({ now = Date.now(), env = process.env } = {}) {
  const counts = { queued: await enqueue({ now, env }), sent: 0, retry: 0, failed: 0, skipped: 0 };
  const due = await db.PayerMail.findAll({
    where: { status: "QUEUED", next_attempt_at: { [Op.lte]: new Date(now) } },
    order: [["next_attempt_at", "ASC"]], limit: settings(env).batch,
  });
  for (const row of due) counts[await deliver(row, { now, env })] += 1;
  return counts;
}

let timer = null;
let running = false;
function start(env = process.env) {
  if (timer) return;
  if (!enabled(env)) {
    logger.info("payer.mail.off", { reason: settings(env).since === null ? "PAYER_MAIL_SINCE not set" : "SMTP not configured" });
    return;
  }
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const counts = await runOnce();
      if (counts.queued || counts.sent || counts.retry || counts.failed || counts.skipped) logger.info("payer.mail.run", counts);
    } catch (err) {
      logger.error("payer.mail.run_failed", { errorName: err.name, errorCode: err.code });
    } finally {
      running = false;
    }
  };
  logger.info("payer.mail.started", { since: new Date(settings(env).since).toISOString() });
  timer = setInterval(tick, 60000);
  timer.unref();
  setTimeout(tick, 20000).unref();
}

module.exports = { start, runOnce, enqueue, deliver, buildMessage, settings, enabled, validEmail, RETRY_MINUTES };
