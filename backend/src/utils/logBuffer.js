// Recent application events for the admin panel's System log (admins only).
// The newest LOG_BUFFER_SIZE events (default 2000, info and above) are kept in memory: they start empty after a
// restart, and the full log stays in PM2's log files. Values of fields that could hold personal data or secrets
// are hidden before an event is kept, and long values are cut.
const Transport = require("winston-transport");

const SIZE = Math.min(Math.max(Number(process.env.LOG_BUFFER_SIZE) || 2000, 100), 10000);
const LEVELS = ["error", "warn", "info"];
const HIDDEN = /(pass|secret|token|cookie|auth|email|mobile|phone|roll|recipient|payload|encdata|card|plaintext|ciphertext)|(^|_)(key|name|ip|address|body|account|to|from)s?$|(Key|Name|Ip|Address)$/i;
const SAFE = new Set(["errorName", "errorCode", "partnerId", "partner", "route", "status", "code", "window", "notice", "by", "username"]);

let events = [];
let seq = 0;

function clean(value, depth = 0) {
  if (value == null || typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "string") return value.length > 300 ? `${value.slice(0, 300)}…` : value;
  if (value instanceof Date) return value.toISOString();
  if (depth > 1) return "[…]";
  if (Array.isArray(value)) return value.slice(0, 10).map(v => clean(v, depth + 1));
  if (typeof value === "object") {
    return Object.fromEntries(Object.entries(value).slice(0, 20).map(([k, v]) =>
      [k, !SAFE.has(k) && HIDDEN.test(k) ? "[hidden]" : clean(v, depth + 1)]));
  }
  return String(value).slice(0, 100);
}

class BufferTransport extends Transport {
  log(info, callback) {
    const { level, message, timestamp, service, ...meta } = info;
    if (LEVELS.includes(level)) {
      // winston keeps its own bookkeeping under Symbol keys; Object.entries leaves them out.
      events.push({ id: ++seq, time: timestamp || new Date().toISOString(), level, event: String(message).slice(0, 120), meta: clean(meta) });
      if (events.length > SIZE) events = events.slice(-SIZE);
    }
    callback();
  }
}

/** Newest first, filtered by level ("error", "warn" = warn and error, "info" = all), event prefix and text. */
function query({ level = "info", event = "", q = "", limit = 200, before = null } = {}) {
  const allowed = LEVELS.slice(0, Math.max(LEVELS.indexOf(level), 0) + 1);
  const text = String(q || "").toLowerCase();
  const out = [];
  for (let i = events.length - 1; i >= 0 && out.length < limit; i--) {
    const e = events[i];
    if (before && e.id >= before) continue;
    if (!allowed.includes(e.level)) continue;
    if (event && !e.event.startsWith(event)) continue;
    if (text && !`${e.event} ${JSON.stringify(e.meta)}`.toLowerCase().includes(text)) continue;
    out.push(e);
  }
  return out;
}

function summary(sinceMs = 24 * 3600000) {
  const since = Date.now() - sinceMs;
  const counts = { error: 0, warn: 0, info: 0 };
  const byEvent = new Map();
  for (const e of events) {
    if (Date.parse(e.time) < since) continue;
    counts[e.level]++;
    if (e.level !== "info") byEvent.set(`${e.level} ${e.event}`, (byEvent.get(`${e.level} ${e.event}`) || 0) + 1);
  }
  const top = [...byEvent.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10)
    .map(([k, n]) => { const [level, event] = k.split(" "); return { level, event, count: n }; });
  return { counts, top, kept: events.length, size: SIZE, oldest: events[0]?.time || null };
}

const reset = () => { events = []; seq = 0; };

module.exports = { BufferTransport, query, summary, clean, reset };
