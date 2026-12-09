// Minimal in-memory, per-client rate limiter (single PM2 process).
// The backend sits behind nginx on 127.0.0.1, which passes the visitor address in X-Real-IP.
// X-Real-IP is only trusted when the connection itself comes from loopback (i.e. from nginx).
const logger = require("../utils/logger");

function clientIp(req) {
  const remote = req.socket?.remoteAddress || "";
  const fromProxy = /^(::1|127\.|::ffff:127\.)/.test(remote);
  return (fromProxy && req.headers["x-real-ip"]) || remote;
}

function rateLimit({ name, windowMs, max }) {
  const hits = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits) if (entry.reset <= now) hits.delete(key);
  }, windowMs).unref();

  return (req, res, next) => {
    const key = clientIp(req);
    const now = Date.now();
    let entry = hits.get(key);
    if (!entry || entry.reset <= now) {
      entry = { count: 0, reset: now + windowMs };
      hits.set(key, entry);
    }
    entry.count += 1;
    if (entry.count > max) {
      if (entry.count === max + 1) logger.warn("http.rate_limited", { limiter: name });
      res.set("Retry-After", String(Math.ceil((entry.reset - now) / 1000)));
      return res.status(429).json({ error: "Too many requests. Please wait and try again.", code: "RATE_LIMITED" });
    }
    return next();
  };
}

module.exports = { rateLimit, clientIp };
