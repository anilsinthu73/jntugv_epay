// Network allowlist for partner portals: which server addresses may call the partner API for each partner.
// The signature proves WHO signed a request; this checks WHERE the call comes from, so a stolen private key
// alone is not enough. It checks the address of the machine that makes the API call (the partner's backend
// server, as seen by nginx), not the address of the partner's website or the student's browser.
//
//   PARTNER_<ID>_ALLOWED_IPS=203.0.113.10, 2001:db8::/48     addresses or CIDR ranges, IPv4 or IPv6
//   PARTNER_IP_ALLOWLIST_MODE=log | enforce                     default log
//
// log:     calls from other addresses are accepted, logged (partner.source_ip.not_allowed) and shown in the
//          admin panel, so the right addresses can be confirmed before switching on enforce.
// enforce: calls from other addresses are refused with 403 PARTNER_SOURCE_IP before any key work.
// A partner without PARTNER_<ID>_ALLOWED_IPS is not restricted (and its sources are still recorded).
// Settings are read on each call; a change in backend/.env needs a backend restart to be loaded.
const net = require("net");
const logger = require("./logger");

const normalise = ip => String(ip || "").trim().replace(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i, "$1");

/** The partner's allowlist from .env: { list: BlockList, entries: [...], invalid: [...] }, or null when not set. */
function allowlist(partnerId, env = process.env) {
  const raw = env[`PARTNER_${partnerId}_ALLOWED_IPS`];
  if (!raw || !raw.trim()) return null;
  const list = new net.BlockList(), entries = [], invalid = [];
  for (const item of raw.split(/[\s,]+/).filter(Boolean)) {
    const [address, bits] = item.split("/");
    const type = net.isIPv4(address) ? "ipv4" : net.isIPv6(address) ? "ipv6" : null;
    const prefix = bits === undefined ? null : Number(bits);
    if (!type || (prefix !== null && (!Number.isInteger(prefix) || prefix < 0 || prefix > (type === "ipv4" ? 32 : 128)))) {
      invalid.push(item);
      continue;
    }
    if (prefix === null) list.addAddress(address, type); else list.addSubnet(address, prefix, type);
    entries.push(item);
  }
  return { list, entries, invalid };
}

const mode = (env = process.env) => (String(env.PARTNER_IP_ALLOWLIST_MODE || "log").trim().toLowerCase() === "enforce" ? "enforce" : "log");

/** Whether this address may call for this partner: true, false, or null when the partner has no allowlist. */
function allowed(partnerId, ip, env = process.env) {
  const rules = allowlist(partnerId, env);
  if (!rules || !rules.entries.length) return null;
  const address = normalise(ip);
  const type = net.isIPv4(address) ? "ipv4" : net.isIPv6(address) ? "ipv6" : null;
  return Boolean(type && rules.list.check(address, type));
}

// Recent source addresses per partner (in memory, for the admin panel): address -> { calls, last, allowed, verified }.
const recent = new Map();
const MAX_SOURCES = 20;
function record(partnerId, ip, { allowed: ok, verified, refused = false }) {
  const address = normalise(ip) || "unknown";
  const sources = recent.get(partnerId) || new Map();
  const entry = sources.get(address) || { calls: 0, refused: 0 };
  sources.delete(address); // keep the most recent last
  sources.set(address, { ...entry, calls: entry.calls + 1, refused: entry.refused + (refused ? 1 : 0), last: new Date().toISOString(), allowed: ok, verified: entry.verified || verified });
  while (sources.size > MAX_SOURCES) sources.delete(sources.keys().next().value);
  recent.set(partnerId, sources);
}
const sourcesOf = partnerId => [...(recent.get(partnerId) || new Map()).entries()].reverse().map(([address, s]) => ({ address, ...s }));

/**
 * Before any key work: in enforce mode, refuse a call from an address outside the partner's allowlist.
 * Returns the check result so the caller can record it once the request is verified.
 */
function checkSource(partnerId, ip) {
  const ok = allowed(partnerId, ip);
  if (ok === false && mode() === "enforce") {
    record(partnerId, ip, { allowed: false, verified: false, refused: true });
    logger.warn("partner.source_ip.refused", { partner: partnerId, source: normalise(ip) });
    return { refuse: true, allowed: false };
  }
  return { refuse: false, allowed: ok };
}

/** After the signature checked out: remember the source, and log it when it is outside the allowlist. */
function noteVerified(partnerId, ip, ok) {
  record(partnerId, ip, { allowed: ok, verified: true });
  if (ok === false) logger.warn("partner.source_ip.not_allowed", { partner: partnerId, source: normalise(ip), mode: mode() });
}

/** For the admin panel. */
function describe(partnerId) {
  const rules = allowlist(partnerId);
  return { mode: mode(), allowed: rules ? rules.entries : [], invalid: rules ? rules.invalid : [], recent: sourcesOf(partnerId) };
}

const reset = () => recent.clear();

module.exports = { allowlist, allowed, mode, checkSource, noteVerified, describe, reset, normalise };
