// Counts API requests per hour, route, partner, HTTP status and error code ("hits and misses").
// Kept in memory and written to api_metrics once a minute (one upsert per distinct bucket), so a
// request costs no database work. Nothing personal is recorded: no client addresses, bodies or IDs.
// For misses (status 400+) the requested API address is kept too (api_misses), for the admin traffic audit:
// a matched route by its pattern, an unknown one by its path without the query string.
const db = require("../models");
const logger = require("../utils/logger");
const { PARTNERS } = require("../utils/partnerAuth");

const pending = new Map();
const misses = new Map();
const MISS_KEYS_MAX = 500; // distinct addresses held between flushes; the rest are counted as "(other addresses)"
const OTHER = "(other addresses)";

// Readable route names; anything unmatched is "unmatched" (404s from scanners and typos).
function routeName(req) {
  const path = `${req.baseUrl || ""}${req.route?.path || ""}`;
  if (!req.route) return "unmatched";
  const name = path.replace(/^\/api\//, "").replace(/\/:[^/]+/g, "").replace(/\//g, ".").replace(/[^a-z0-9.-]/gi, "") || "root";
  return (req.get("X-Partner-Id") && name === "payment.initiate" ? "partner.initiate" : name).slice(0, 64);
}

function partnerOf(req) {
  const id = String(req.get("X-Partner-Id") || "").toUpperCase();
  if (!id) return "";
  return PARTNERS[id] ? id : "UNKNOWN";
}

/** The API address of a request, safe to store: route pattern when matched, else the path (no query string). */
function missPath(req) {
  if (req.route) return `${req.baseUrl || ""}${req.route.path || ""}`.slice(0, 128);
  const path = String(req.originalUrl || "").split(/[?#]/)[0].replace(/[^\x21-\x7e]/g, "?");
  return path.length > 120 ? path.slice(0, 120) + "…" : path || "/";
}

const hourOf = time => {
  const d = new Date(time);
  d.setUTCMinutes(0, 0, 0);
  return d;
};

function recordMiss({ time = Date.now(), method, path, route, partner = "", status, code = "" }) {
  let key = [hourOf(time).toISOString(), String(method || "GET").slice(0, 8), path, route, partner, status, code].join("\u0001");
  if (!misses.has(key) && misses.size >= MISS_KEYS_MAX) key = [hourOf(time).toISOString(), "-", OTHER, route, partner, status, code].join("\u0001");
  misses.set(key, (misses.get(key) || 0) + 1);
}

function record({ time = Date.now(), route, partner = "", status, code = "", ms = 0 }) {
  const key = [hourOf(time).toISOString(), route, partner, status, code].join("|");
  const entry = pending.get(key) || { hits: 0, total: 0, max: 0 };
  entry.hits += 1;
  entry.total += ms;
  entry.max = Math.max(entry.max, ms);
  pending.set(key, entry);
}

/** Express middleware: put it before the API routes. */
function middleware(req, res, next) {
  const start = process.hrtime.bigint();
  let code = "";
  const json = res.json.bind(res);
  res.json = body => {
    if (body && typeof body === "object" && typeof body.code === "string") code = body.code.slice(0, 48);
    return json(body);
  };
  res.on("finish", () => {
    if (!String(req.originalUrl || "").startsWith("/api")) return;
    const ms = Number((process.hrtime.bigint() - start) / 1_000_000n);
    const route = routeName(req);
    if (route.startsWith("admin.metrics")) return; // the traffic page itself is not traffic
    const partner = partnerOf(req);
    record({ route, partner, status: res.statusCode, code, ms });
    if (res.statusCode >= 400) recordMiss({ method: req.method, path: missPath(req), route, partner, status: res.statusCode, code });
  });
  next();
}

async function flushMisses() {
  if (!misses.size) return;
  const rows = [...misses.entries()];
  misses.clear();
  const values = rows.map(([key, hits]) => {
    const [hour, method, path, route, partner, status, code] = key.split("\u0001");
    return [new Date(hour), method, path, route, partner, Number(status), code, hits];
  });
  try {
    await db.sequelize.query(
      `INSERT INTO api_misses (hour, method, path, route, partner_id, status, code, hits) VALUES ${values.map(() => "(?,?,?,?,?,?,?,?)").join(",")}
       ON DUPLICATE KEY UPDATE hits = hits + VALUES(hits)`,
      { replacements: values.flat() });
  } catch (err) {
    if (misses.size < 2000) for (const [key, hits] of rows) misses.set(key, (misses.get(key) || 0) + hits);
    logger.warn("metrics.miss_flush_failed", { errorName: err.name });
  }
}

async function flush() {
  await flushMisses();
  if (!pending.size) return 0;
  const rows = [...pending.entries()];
  pending.clear();
  const values = rows.map(([key, e]) => {
    const [hour, route, partner, status, code] = key.split("|");
    return [new Date(hour), route, partner, Number(status), code, e.hits, e.total, e.max];
  });
  try {
    await db.sequelize.query(
      `INSERT INTO api_metrics (hour, route, partner_id, status, code, hits, total_ms, max_ms) VALUES ${values.map(() => "(?,?,?,?,?,?,?,?)").join(",")}
       ON DUPLICATE KEY UPDATE hits = hits + VALUES(hits), total_ms = total_ms + VALUES(total_ms), max_ms = GREATEST(max_ms, VALUES(max_ms))`,
      { replacements: values.flat() });
  } catch (err) {
    // Put them back so the next flush retries; drop if the backlog grows too large.
    if (pending.size < 5000) for (const [key, e] of rows) {
      const cur = pending.get(key) || { hits: 0, total: 0, max: 0 };
      pending.set(key, { hits: cur.hits + e.hits, total: cur.total + e.total, max: Math.max(cur.max, e.max) });
    }
    logger.warn("metrics.flush_failed", { errorName: err.name });
  }
  return values.length;
}

let timer = null;
function start() {
  if (timer) return;
  timer = setInterval(() => { flush().catch(() => {}); }, 60000);
  timer.unref();
}

// Metrics older than this are deleted daily (hourly rows; 400 days keeps a year of comparisons).
// Miss addresses are kept 90 days (API_MISSES_RETENTION_DAYS).
async function prune(days = Number(process.env.API_METRICS_RETENTION_DAYS) || 400, missDays = Number(process.env.API_MISSES_RETENTION_DAYS) || 90) {
  const before = d => ({ where: { hour: { [db.Sequelize.Op.lt]: new Date(Date.now() - d * 86400000) } } });
  await db.ApiMiss.destroy(before(missDays));
  return db.ApiMetric.destroy(before(days));
}

module.exports = { middleware, record, recordMiss, missPath, flush, start, prune, routeName, _pending: pending, _misses: misses };
