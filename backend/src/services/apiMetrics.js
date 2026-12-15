// Counts API requests per hour, route, partner, HTTP status and error code ("hits and misses").
// Kept in memory and written to api_metrics once a minute (one upsert per distinct bucket), so a
// request costs no database work. Nothing personal is recorded: no addresses, bodies or IDs.
const db = require("../models");
const logger = require("../utils/logger");
const { PARTNERS } = require("../utils/partnerAuth");

const pending = new Map();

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

const hourOf = time => {
  const d = new Date(time);
  d.setUTCMinutes(0, 0, 0);
  return d;
};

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
    if (route === "admin.metrics") return; // the dashboard polling itself is not traffic
    record({ route, partner: partnerOf(req), status: res.statusCode, code, ms });
  });
  next();
}

async function flush() {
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
async function prune(days = Number(process.env.API_METRICS_RETENTION_DAYS) || 400) {
  return db.ApiMetric.destroy({ where: { hour: { [db.Sequelize.Op.lt]: new Date(Date.now() - days * 86400000) } } });
}

module.exports = { middleware, record, flush, start, prune, routeName, _pending: pending };
