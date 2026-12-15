// Maintenance mode and scheduled maintenance windows. Policy: docs/admin-panel.md.
//
// While maintenance is on (switched on in the admin panel, or a scheduled window is running):
//   closed: new payments (POST /api/payment/initiate, public and partner) and the payment page
//           (GET /api/payment/checkout/:token). Replies: 503 MAINTENANCE.
//   open:   SBI returns and callbacks, status checks, receipts, cancel, public keys: a payment already
//           at the bank always completes and is recorded.
// Notices for a window: "announce" when scheduled, reminders (default 24 h and 1 h before), "start", "end".
const { Op } = require("sequelize");
const db = require("../models");
const logger = require("../utils/logger");
const mailer = require("./mailer");

const REFRESH_MS = 15000;
const STUDENT_WINDOW_HOURS = 6;     // students whose payment started this recently (or is PENDING) are mailed
const STUDENT_MAIL_CAP = 500;       // per notice, to stay well inside Google's daily limit
const DEFAULT_MESSAGE = "Online payments are paused for scheduled maintenance. Please try again later.";

let state = { manual: false, manualMessage: "", manualSince: null, manualBy: null, window: null, upcoming: [], loadedAt: 0 };

async function readSetting(key) {
  const row = await db.PortalSetting.findByPk(key, { raw: true });
  return row ? row.value : null;
}

async function writeSetting(key, value, user) {
  await db.PortalSetting.upsert({ key, value, updated_by: user || null });
}

async function refresh(now = new Date()) {
  const manual = JSON.parse((await readSetting("maintenance")) || "null") || {};
  const windows = await db.MaintenanceWindow.findAll({
    where: { status: { [Op.in]: ["SCHEDULED", "ACTIVE"] }, ends_at: { [Op.gt]: now } },
    order: [["starts_at", "ASC"]], raw: true,
  });
  state = {
    manual: Boolean(manual.on),
    manualMessage: manual.message || "",
    manualSince: manual.since || null,
    manualBy: manual.by || null,
    window: windows.find(w => new Date(w.starts_at) <= now) || null,
    upcoming: windows.filter(w => new Date(w.starts_at) > now),
    loadedAt: Date.now(),
  };
  return state;
}

/** Current maintenance state from the cache (refreshed every 15 seconds, and at once after a change). */
function current(now = new Date()) {
  const win = state.window && new Date(state.window.starts_at) <= now && new Date(state.window.ends_at) > now ? state.window : null;
  const active = state.manual || Boolean(win);
  return {
    active,
    source: state.manual ? "manual" : win ? "scheduled" : null,
    message: state.manual ? (state.manualMessage || DEFAULT_MESSAGE) : win ? win.message : null,
    title: win ? win.title : state.manual ? "Maintenance" : null,
    until: win ? win.ends_at : null,
    since: state.manual ? state.manualSince : win ? win.starts_at : null,
    by: state.manual ? state.manualBy : null,
    next: state.upcoming[0] ? publicWindow(state.upcoming[0]) : null,
  };
}

const publicWindow = w => ({ id: w.id, title: w.title, message: w.message, starts_at: w.starts_at, ends_at: w.ends_at });

/** What the public site shows (banner / notice). Upcoming windows are shown from 7 days before. */
function publicNotice(now = new Date()) {
  const c = current(now);
  const soon = state.upcoming.filter(w => new Date(w.starts_at) - now <= 7 * 86400000).map(publicWindow);
  return { active: c.active, title: c.title, message: c.message, until: c.until, upcoming: soon };
}

async function setManual(on, message, user) {
  const value = on ? { on: true, message: String(message || "").slice(0, 500), since: new Date().toISOString(), by: user } : { on: false };
  await writeSetting("maintenance", JSON.stringify(value), user);
  await refresh();
  logger.warn(on ? "maintenance.manual_on" : "maintenance.manual_off", { by: user });
  return current();
}

/** Express middleware for the routes that start a payment. */
function guard(req, res, next) {
  const c = current();
  if (!c.active) return next();
  res.set("Retry-After", c.until ? String(Math.max(60, Math.ceil((new Date(c.until) - Date.now()) / 1000))) : "1800");
  return res.status(503).json({ error: c.message, code: "MAINTENANCE", until: c.until });
}

// ---------- Notices ----------
const fmt = d => new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) + " IST";

function compose(win, notice) {
  const when = `${fmt(win.starts_at)} to ${fmt(win.ends_at)}`;
  if (notice === "cancel") {
    const text = `The maintenance planned for ${when} (${win.title}) has been cancelled. Online payments on pay.jntugv.edu.in continue as usual.\n\nJNTU-GV e-Payment Portal\nhttps://pay.jntugv.edu.in\n\nThis is an automated message; please do not reply.`;
    return { subject: `[JNTU-GV ePay] Maintenance cancelled: ${win.title}`, text, html: `<div style="font-family:Arial,sans-serif;color:#14263a"><p>${text.split("\n\n")[0].replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]))}</p><p style="color:#55687a;font-size:12px">JNTU-GV e-Payment Portal · pay.jntugv.edu.in<br>This is an automated message; please do not reply.</p></div>` };
  }
  const head = {
    announce: `Scheduled maintenance: ${win.title}`,
    start: `Maintenance started: ${win.title}`,
    end: `Maintenance completed: ${win.title}`,
  }[notice] || `Reminder: ${win.title} at ${fmt(win.starts_at)}`;
  const lead = notice === "end"
    ? "The maintenance is complete and online payments on pay.jntugv.edu.in are open again."
    : notice === "start"
      ? `Online payments on pay.jntugv.edu.in are paused until ${fmt(win.ends_at)}.`
      : `Online payments on pay.jntugv.edu.in will be paused from ${when}.`;
  const body = notice === "end" ? "" : `\n\n${win.message}\n\nPayments already made are safe: payments in progress at SBI are completed and recorded. Please do not pay twice.`;
  const text = `${lead}${body}\n\nJNTU-GV e-Payment Portal\nhttps://pay.jntugv.edu.in\n\nThis is an automated message; please do not reply.`;
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const html = `<div style="font-family:Arial,sans-serif;max-width:560px;color:#14263a">
<h2 style="color:#0b2239;font-size:18px">${esc(head)}</h2><p>${esc(lead)}</p>
${notice === "end" ? "" : `<p style="white-space:pre-line">${esc(win.message)}</p><p>Payments already made are safe: payments in progress at SBI are completed and recorded. Please do not pay twice.</p>`}
<p style="color:#55687a;font-size:12px">JNTU-GV e-Payment Portal · <a href="https://pay.jntugv.edu.in">pay.jntugv.edu.in</a><br>This is an automated message; please do not reply.</p></div>`;
  return { subject: `[JNTU-GV ePay] ${head}`, text, html };
}

async function recipients(audiences, now = new Date()) {
  const list = [];
  const groups = audiences.filter(a => a === "PARTNER" || a === "STAFF");
  if (groups.length) {
    const contacts = await db.NotificationContact.findAll({ where: { active: true, group_name: { [Op.in]: groups } }, raw: true });
    for (const c of contacts) list.push({ audience: c.group_name, email: c.email });
  }
  if (audiences.includes("STUDENTS")) {
    const since = new Date(now - STUDENT_WINDOW_HOURS * 3600000);
    const rows = await db.Payment.findAll({
      where: { email: { [Op.ne]: null }, [Op.or]: [{ status: "PENDING" }, { status: "INITIATED", createdAt: { [Op.gte]: since } }] },
      attributes: ["email"], group: ["email"], limit: STUDENT_MAIL_CAP, raw: true,
    });
    for (const r of rows) list.push({ audience: "STUDENT", email: r.email });
  }
  const seen = new Set();
  return list.filter(r => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.email || "") && !seen.has(r.email.toLowerCase()) && seen.add(r.email.toLowerCase()));
}

async function sendNotice(win, notice) {
  const audiences = String(win.audiences || "").split(",").map(s => s.trim()).filter(Boolean);
  const already = new Set((await db.MailLog.findAll({ where: { window_id: win.id, notice }, attributes: ["recipient"], raw: true })).map(r => r.recipient.toLowerCase()));
  const mail = compose(win, notice);
  const counts = { SENT: 0, FAILED: 0, SKIPPED: 0 };
  for (const r of await recipients(audiences)) {
    if (already.has(r.email.toLowerCase())) continue;
    let status, error = null;
    try {
      status = await mailer.send({ to: r.email, ...mail });
    } catch (err) {
      status = "FAILED";
      error = String(err.code || err.name || "error").slice(0, 255);
    }
    counts[status]++;
    await db.MailLog.create({ window_id: win.id, notice, audience: r.audience, recipient: r.email, status, error });
  }
  logger.info("maintenance.notice", { window: win.id, notice, ...counts });
  return counts;
}

const sentList = win => { try { return JSON.parse(win.notices_sent || "[]"); } catch { return []; } };

async function markSent(win, notice, extra = {}) {
  const list = [...new Set([...sentList(win), notice])];
  await db.MaintenanceWindow.update({ notices_sent: JSON.stringify(list), ...extra }, { where: { id: win.id } });
  win.notices_sent = JSON.stringify(list);
}

/** Runs every minute: starts and ends windows and sends their notices. */
async function tick(now = new Date()) {
  const windows = await db.MaintenanceWindow.findAll({
    where: { status: { [Op.in]: ["SCHEDULED", "ACTIVE"] } }, order: [["starts_at", "ASC"]], raw: true,
  });
  for (const win of windows) {
    const start = new Date(win.starts_at), end = new Date(win.ends_at), sent = sentList(win);
    if (end <= now) {
      if (!sent.includes("end") && sent.includes("start")) await sendNotice(win, "end");
      await markSent(win, "end", { status: "COMPLETED" });
      logger.warn("maintenance.window_ended", { window: win.id });
      continue;
    }
    if (start <= now) {
      if (win.status !== "ACTIVE") { await db.MaintenanceWindow.update({ status: "ACTIVE" }, { where: { id: win.id } }); logger.warn("maintenance.window_started", { window: win.id }); }
      if (!sent.includes("start")) { await sendNotice(win, "start"); await markSent(win, "start"); }
      continue;
    }
    const minutesLeft = (start - now) / 60000;
    const reminders = String(win.reminders || "").split(",").map(Number).filter(n => n > 0).sort((a, b) => a - b);
    if (!sent.includes("announce")) {
      // The announcement covers any reminder that is already due.
      await sendNotice(win, "announce");
      await markSent(win, "announce");
      for (const m of reminders.filter(m => minutesLeft <= m)) await markSent(win, `remind-${m}`);
      continue;
    }
    // Only the nearest due reminder is sent (no burst of stale ones).
    const due = reminders.find(m => minutesLeft <= m && !sent.includes(`remind-${m}`));
    if (due) {
      await sendNotice(win, `remind-${due}`);
      for (const m of reminders.filter(m => m >= due)) await markSent(win, `remind-${m}`);
    }
  }
  await refresh(now);
}

let timers = [];
function start() {
  if (timers.length) return;
  const safe = (fn, name) => () => fn().catch(err => logger.error(name, { errorName: err.name, errorCode: err.code }));
  safe(refresh, "maintenance.refresh_failed")();
  timers = [
    setInterval(safe(refresh, "maintenance.refresh_failed"), REFRESH_MS),
    setInterval(safe(tick, "maintenance.tick_failed"), 60000),
  ];
  timers.forEach(t => t.unref());
}

module.exports = { current, publicNotice, setManual, guard, refresh, tick, sendNotice, compose, recipients, start, DEFAULT_MESSAGE, _setState: s => { state = { ...state, ...s }; } };
