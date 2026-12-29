import React from "react";
import { adminApi } from "./adminApi";
import { useAdminData, num, when } from "./useAdminData";

// Plain names for the API endpoints (route names from backend/src/services/apiMetrics.js).
export const ROUTE_NAMES = {
  "payment.initiate": "Start payment (public form)", "partner.initiate": "Start payment (partner portal)", "payment.checkout": "Payment page",
  "payment.checkout.cancel": "Cancel on payment page", "payment.success": "Return from SBI (success)", "payment.failure": "Return from SBI (failure)",
  "payment.return": "Return from SBI", "payment.callback": "SBI callback", "payment.sbipush-response": "SBI push", "payment.payment-response": "Receipt",
  "payment.status": "Receipt status", "payment.partner.status": "Partner status check", "payment.partner.jwks.json": "Public keys (JWKS)",
  "system.services": "Open services", "system.maintenance": "Maintenance notice", "system.health": "Health check", unmatched: "Unknown address",
  "admin.login": "Admin sign-in", "admin.setup": "Admin first sign-in",
};
export const routeName = r => ROUTE_NAMES[r] || (String(r).startsWith("admin.") ? `Admin: ${String(r).slice(6).replaceAll(".", " ")}` : r);

// Why a request was refused, in plain words, by error code (backend `code` in the JSON answer).
const REASONS = {
  NOT_FOUND: "No such API address. Usually automated scanners looking for files, or an old link; nothing is served.",
  METHOD_NOT_ALLOWED: "The address exists but takes POST only, e.g. someone opened the payment start address in a browser.",
  ADMIN_SIGNIN: "An admin page was asked for without a signed-in session (not signed in, or the session expired).",
  ADMIN_SIGNIN_FAILED: "Admin sign-in refused: wrong user name, password or authenticator code.",
  ADMIN_CSRF: "Admin change refused: the request did not come from the admin panel.",
  ADMIN_SCOPE: "A team account tried to open something outside its own payments.",
  ADMIN_READ_ONLY: "A viewer account tried to change something.",
  ADMIN_ERROR: "Admin panel server error: check the error log.", ADMIN_UNAVAILABLE: "Admin panel not available (database or setup problem).",
  VALIDATION_ERROR: "The request data failed the checks (a field missing or in the wrong format).",
  RATE_LIMITED: "Too many requests from one address in a short time; they were slowed down.",
  MAINTENANCE: "Refused because a maintenance window was on.", SERVICE_DISABLED: "That payment service is switched off.",
  PAYMENTS_UNAVAILABLE: "Payments are paused on the portal.", CHECKOUT_INVALID: "Payment link not valid (wrong, or already used).",
  CHECKOUT_EXPIRED: "Payment link expired.", ORDER_NOT_FOUND: "No order with that reference.",
  RECEIPT_FORBIDDEN: "Receipt asked for from a browser that did not make the payment.",
  HISTORY_FORBIDDEN: "Old payment-history address; history needs identity verification.", PREVIEW_FORBIDDEN: "Service preview without the preview key.",
  PARTNER_SOURCE_IP: "Partner call from an address that is not on that partner's allowlist.",
  PARTNER_SIGNATURE: "Partner request signature did not verify (wrong key, or the request was changed).",
  PARTNER_DECRYPT: "Partner request could not be decrypted (wrong encryption key).",
  PARTNER_TIMESTAMP: "Partner request too old, or the partner server's clock is wrong (more than 5 minutes).",
  PARTNER_REPLAY: "The same partner request was sent twice.", PARTNER_UNKNOWN: "Unknown partner ID.",
  PARTNER_CLAIMS: "Partner request is missing required fields in its signed part.", PARTNER_ENCRYPTION_REQUIRED: "Partner request was not encrypted.",
  PARTNER_CATEGORY: "Partner asked for a fee category it may not use.", PARTNER_ONLY: "That category can be started by a partner portal only.",
  PARTNER_TEST_DISABLED: "Test payment while that partner's test window is closed.", PARTNER_TEST_ROLL: "Test payment for a roll number not on the pilot list.",
  PARTNER_AUTH_UNAVAILABLE: "Partner keys not available on the server (configuration problem).", PARTNER_REPLY_UNAVAILABLE: "Reply to the partner could not be sealed (key problem).",
  JWKS_UNAVAILABLE: "This portal's public keys could not be read (configuration problem).", INITIATION_FAILED: "The payment could not be started with SBI.",
  STATUS_UNAVAILABLE: "SBI's status could not be read.", FEE_SETTLEMENT_UNAVAILABLE: "No SBI settlement account is set for that fee.",
  CANCEL_FAILED: "The cancel could not be completed.", MAIL_DISABLED: "Mail is not configured.",
};
const BY_STATUS = { 400: "Bad request.", 401: "Not signed in, or not authorised.", 403: "Refused.", 404: "Not found.", 405: "Wrong method.", 429: "Too many requests." };

export function reason(m) {
  if (m.code && REASONS[m.code]) return REASONS[m.code];
  if (!m.code && (String(m.route).startsWith("partner.") || m.partner_id)) return "Refused. The reason is inside the encrypted reply to the partner: see the partner.* entries in the system log.";
  if (m.status >= 500) return "Server error: check the error log for this time.";
  return BY_STATUS[m.status] || "Refused.";
}

const Http = ({ status }) => <span className={`adm-pill ${status >= 500 ? "bad" : "warn"}`}>{status}</span>;

/** "29 Dec 2026, 11:30 am – 12:30 pm IST" or "29 Dec 2026 (IST)". */
export function bucketText(span, key) {
  if (span === "day") return new Date(`${key}T00:00:00+05:30`).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium" }) + " (IST)";
  const t = new Date(key), t2 = new Date(t.getTime() + 3600000);
  const tm = d => d.toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" });
  return `${t.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium" })}, ${tm(t)} – ${tm(t2)} IST`;
}

/** The audit of one bar: every miss with its reason and address, then what was answered. */
export function BucketDetail({ span, at, onClose }) {
  const state = useAdminData(() => adminApi.metricsBucket({ span, at }), [span, at]);
  const d = state.data;
  const routes = d?.routes || [];
  const total = routes.reduce((a, r) => a + r.hits, 0);
  const missRows = routes.filter(r => r.status >= 400);
  const misses = missRows.reduce((a, r) => a + r.hits, 0);
  const errors = missRows.filter(r => r.status >= 500).reduce((a, r) => a + r.hits, 0);
  const hits = routes.filter(r => r.status < 400);
  // With addresses (recorded from the first api_misses row on), else the counts per endpoint and reason.
  const list = d?.addresses?.length ? d.addresses : missRows.map(r => ({ ...r, method: null, path: null }));
  const top = [...missRows].sort((a, b) => b.hits - a.hits)[0];
  const sources = new Set(list.filter(m => m.path).map(m => m.path)).size;
  // One group per reason (status + code): the explanation once, then the addresses asked for.
  const groups = [];
  for (const m of list) {
    const k = `${m.status}|${m.code}|${reason(m)}`;
    let g = groups.find(x => x.k === k);
    if (!g) groups.push(g = { k, status: m.status, code: m.code, text: reason(m), hits: 0, rows: [] });
    g.hits += m.hits; g.rows.push(m);
  }
  groups.sort((a, b) => b.hits - a.hits);

  return (
    <section className="adm-card adm-bucket" aria-live="polite">
      <div className="adm-bucket-head">
        <h2>Requests on {bucketText(span, at)}</h2>
        <button type="button" className="adm-btn adm-btn-quiet" onClick={onClose}>Close</button>
      </div>
      {!d ? <p className="adm-muted">{state.error || "Loading…"}</p> : (
        <>
          <div className="adm-tiles">
            <div className="adm-tile"><span>Requests</span><strong>{num(total)}</strong></div>
            <div className="adm-tile"><span>Hits (answered)</span><strong>{num(total - misses)}</strong></div>
            <div className={`adm-tile${misses ? " warn" : ""}`}><span>Misses (refused or failed)</span><strong>{num(misses)}</strong>{total > 0 && <small>{Math.round((misses / total) * 100)}% of requests</small>}</div>
            <div className={`adm-tile${errors ? " warn" : ""}`}><span>Server errors (5xx)</span><strong>{num(errors)}</strong></div>
          </div>

          {misses > 0 && top && (
            <p className={`adm-banner ${errors ? "warn" : "info"}`}>
              <strong>Main reason: </strong>{reason(top)} {num(top.hits)} of {num(misses)} misses ({Math.round((top.hits / misses) * 100)}%){top.route === "unmatched" && sources > 3 ? `, across ${sources} different addresses` : ""}.
              {errors ? " There were server errors: check the error log for this time." : " No server errors: the portal answered every request it should."}
            </p>
          )}

          <h3 className="adm-sub">Misses: what was refused, and why</h3>
          {!misses ? <p className="adm-muted">No misses in this period.</p> : (
            groups.map(g => (
              <div key={g.k} className="adm-miss-group">
                <div className="adm-miss-head">
                  <Http status={g.status} />
                  <p>{g.text}{g.code && <span className="adm-mono">{g.code}</span>}</p>
                  <strong>{num(g.hits)}<small>{Math.round((g.hits / misses) * 100)}% of misses</small></strong>
                </div>
                <div className="adm-table-wrap"><table className="adm-table adm-miss-table">
                  <thead><tr><th>Address asked for</th><th className="adm-hide-sm">Endpoint</th>{g.rows.some(m => m.partner_id) && <th>Partner</th>}<th className="num">Count</th></tr></thead>
                  <tbody>{g.rows.map((m, i) => (
                    <tr key={`${m.method}${m.path}${m.route}${m.partner_id}${i}`}>
                      <td>{m.path ? <span className="adm-mono">{m.method && m.method !== "-" && <b>{m.method} </b>}{m.path}</span> : <span className="adm-muted">Not recorded</span>}</td>
                      <td className="adm-hide-sm">{routeName(m.route)}</td>
                      {g.rows.some(x => x.partner_id) && <td>{m.partner_id || <span className="adm-muted">—</span>}</td>}
                      <td className="num">{num(m.hits)}</td>
                    </tr>
                  ))}</tbody>
                </table></div>
              </div>
            ))
          )}
          {misses > 0 && !d.addresses?.length && (
            <p className="adm-muted adm-small">Addresses are recorded from {d.addressesSince ? when(d.addressesSince) : "this release"} on; for earlier periods only the endpoint and reason are known. The web server's access log has the full detail.</p>
          )}

          <h3 className="adm-sub">Hits: what was answered</h3>
          {!hits.length ? <p className="adm-muted">No answered requests in this period.</p> : (
            <div className="adm-table-wrap"><table className="adm-table">
              <thead><tr><th>Endpoint</th>{hits.some(r => r.partner_id) && <th>Partner</th>}<th>Status</th><th className="num">Count</th><th className="num">Avg ms</th><th className="num adm-hide-sm">Max ms</th></tr></thead>
              <tbody>{hits.map(r => (
                <tr key={`${r.route}${r.partner_id}${r.status}${r.code}`}>
                  <td>{routeName(r.route)}<br /><small className="adm-mono adm-muted">{r.route}</small></td>
                  {hits.some(x => x.partner_id) && <td>{r.partner_id || <span className="adm-muted">—</span>}</td>}
                  <td>{r.status}</td>
                  <td className="num">{num(r.hits)}</td><td className="num">{num(r.avg_ms)}</td><td className="num adm-hide-sm">{num(r.max_ms)}</td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
          <p className="adm-muted adm-small">Counts only. No client IP addresses, request bodies or query strings are stored.</p>
        </>
      )}
    </section>
  );
}
