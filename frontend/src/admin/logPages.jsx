import React, { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { adminApi } from "./adminApi";
import { useAdminData, when, num } from "./useAdminData";
import { Loading, PageHead } from "./pages";
import { Pager } from "./maintenancePages";

// Plain-language names for audit actions; anything else is shown as it is.
const ACTIONS = {
  login: "Signed in", logout: "Signed out", "login.failed": "Sign-in failed", "login.locked": "Account locked", "setup.completed": "Finished first sign-in",
  "setup.failed": "First sign-in: wrong code", "payment.view": "Opened a payment", "payment.verify": "Re-checked a payment with SBI",
  "report.export": "Downloaded a CSV", "audit.export": "Downloaded the audit log", "maintenance.on": "Switched maintenance on", "maintenance.off": "Switched maintenance off",
  "maintenance.message": "Changed the maintenance message", "maintenance.window.create": "Scheduled maintenance", "maintenance.window.update": "Changed scheduled maintenance",
  "maintenance.window.cancel": "Cancelled or ended maintenance", "announcement.on": "Set the portal announcement", "announcement.off": "Removed the portal announcement",
  "contact.create": "Added a contact", "contact.update": "Changed a contact", "contact.delete": "Removed a contact", "mail.test": "Sent a test mail",
};
const GROUPS = [["login.", "Sign-in"], ["setup.", "First sign-in"], ["payment.", "Payments"], ["report.", "Downloads"], ["maintenance.", "Maintenance"], ["announcement.", "Announcements"], ["contact.", "Contacts"], ["mail.", "Mail"]];
const tone = a => (/failed|locked/.test(a) ? "bad" : /^maintenance\.(on|window)|announcement/.test(a) ? "warn" : a.startsWith("login") || a === "logout" ? "muted" : "info");

/* ---------------------------- audit ---------------------------- */

export function Audit() {
  const [params, setParams] = useSearchParams();
  const f = { user: params.get("user") || "", action: params.get("action") || "", from: params.get("from") || "", to: params.get("to") || "", q: params.get("q") || "", page: params.get("page") || "1" };
  const query = Object.fromEntries(Object.entries(f).filter(([, v]) => v));
  const state = useAdminData(() => adminApi.audit(query), [params.toString()]);
  const [q, setQ] = useState(f.q);
  const set = changes => { const next = new URLSearchParams(params); for (const [k, v] of Object.entries(changes)) v ? next.set(k, v) : next.delete(k); if (!("page" in changes)) next.delete("page"); setParams(next); };
  const d = state.data;
  const pages = d ? Math.max(1, Math.ceil(d.total / d.size)) : 1;
  const filtered = ["user", "action", "from", "to", "q"].some(k => f[k]);
  const { page, ...csvQuery } = query;
  return (
    <>
      <PageHead title="Audit log">
        <a className="adm-btn adm-btn-quiet" href={adminApi.auditCsvUrl(csvQuery)}>Download (CSV)</a>
        <button type="button" className="adm-btn adm-btn-quiet" onClick={state.reload}>Refresh</button>
      </PageHead>
      <p className="adm-intro">Everything done in the admin panel: sign-ins, payments opened or re-checked, downloads, maintenance and contacts. Entries are never changed or deleted.</p>
      <section className="adm-card adm-filter-card">
        <div className="adm-filter-row">
          <label>Person<select value={f.user} onChange={e => set({ user: e.target.value })}><option value="">Everyone</option>{(d?.users || (f.user ? [f.user] : [])).map(u => <option key={u} value={u}>{u}</option>)}</select></label>
          <label>Action<select value={f.action} onChange={e => set({ action: e.target.value })}>
            <option value="">All</option>
            <optgroup label="Groups">{GROUPS.map(([v, t]) => <option key={v} value={v}>{t} (all)</option>)}</optgroup>
            <optgroup label="Single actions">{(d?.actions || []).map(a => <option key={a.action} value={a.action}>{ACTIONS[a.action] || a.action} ({num(a.count)})</option>)}</optgroup>
          </select></label>
          <label>From<input type="date" value={f.from} max={f.to || undefined} onChange={e => set({ from: e.target.value })} /></label>
          <label>To<input type="date" value={f.to} min={f.from || undefined} onChange={e => set({ to: e.target.value })} /></label>
          <form className="adm-search" onSubmit={e => { e.preventDefault(); set({ q: q.trim() }); }}>
            <label>Detail contains<input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Order no., email, window title…" /></label>
            <button type="submit" className="adm-btn adm-btn-quiet">Search</button>
          </form>
        </div>
        {filtered && <button type="button" className="adm-link" onClick={() => { setQ(""); setParams(new URLSearchParams()); }}>Clear filters</button>}
      </section>
      {!d ? <Loading state={state} /> : (
        <section className="adm-card">
          <p className="adm-muted adm-small">{num(d.total)} entries{filtered ? " match" : ""}.</p>
          {!d.entries.length ? <p className="adm-empty">No entries match.</p> : (
            <div className="adm-table-wrap"><table className="adm-table adm-table-sticky">
              <thead><tr><th>Time</th><th>Person</th><th>Action</th><th>Detail</th><th>Address</th></tr></thead>
              <tbody>{d.entries.map(e => (
                <tr key={e.id}>
                  <td className="adm-nowrap">{when(e.createdAt)}</td>
                  <td><button type="button" className="adm-link" onClick={() => set({ user: e.username })} title="Only this person">{e.username || "—"}</button></td>
                  <td><span className={`adm-pill ${tone(e.action)}`}>{ACTIONS[e.action] || e.action}</span><br /><small className="adm-muted adm-mono">{e.action}</small></td>
                  <td className="adm-detail">{e.detail || "—"}</td>
                  <td className="adm-mono">{e.ip}</td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
          {pages > 1 && <Pager page={d.page} pages={pages} onPage={p => set({ page: p > 1 ? String(p) : "" })} />}
        </section>
      )}
    </>
  );
}

/* ---------------------------- system log ---------------------------- */

const LEVELS = [["error", "Errors"], ["warn", "Warnings and errors"], ["info", "Everything"]];
// What the most common events mean, for whoever is on duty.
const EVENT_HELP = {
  "payment.bank_status.unrecognised": "SBI sent a status word the portal does not know; the order stays pending. Tell the developer.",
  "payment.bank_stage.unrecognised": "SBI described a paid order's stage in new words; shown as it is. Tell the developer.",
  "payment.sweep.check_failed": "SBI could not be asked about an order; it is tried again later.",
  "partner.status.settlement_check_failed": "A partner's status call could not reach SBI; the last known stage was returned.",
  "mail.verify_failed": "The mail server could not be reached. Check Contacts & mail.",
  "admin.request_failed": "An admin panel request failed on the server.",
  "maintenance.manual_on": "Maintenance was switched on.", "maintenance.manual_off": "Maintenance was switched off.",
};

export function SystemLog() {
  const [level, setLevel] = useState("warn");
  const [event, setEvent] = useState("");
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [live, setLive] = useState(true);
  const [older, setOlder] = useState([]);
  const params = { level, ...(event ? { event } : {}), ...(search ? { q: search } : {}) };
  const state = useAdminData(() => adminApi.logs(params), [level, event, search], { refreshMs: live ? 30000 : 0 });
  const [open, setOpen] = useState(null);
  const d = state.data;
  const events = d ? [...d.events, ...older] : [];
  const reset = fn => { setOlder([]); fn(); };
  const loadOlder = async () => {
    const last = events[events.length - 1];
    if (!last) return;
    const more = await adminApi.logs({ ...params, before: last.id });
    setOlder(o => [...o, ...more.events]);
  };
  return (
    <>
      <PageHead title="System log">
        <label className="adm-check"><input type="checkbox" checked={live} onChange={e => setLive(e.target.checked)} />Refresh every 30 s</label>
        <button type="button" className="adm-btn adm-btn-quiet" onClick={() => reset(state.reload)}>Refresh</button>
      </PageHead>
      <p className="adm-intro">Recent events from the payment server, newest first. Fields that could hold personal data are hidden. The list starts empty when the server restarts{d ? ` (last restart ${when(d.startedAt)})` : ""}; the full log stays in the server's PM2 log files.</p>
      {d && (
        <div className="adm-tiles">
          <button type="button" className={`adm-tile adm-tile-btn${d.summary.counts.error ? " bad" : ""}`} onClick={() => reset(() => setLevel("error"))}><span>Errors (24 h)</span><strong>{num(d.summary.counts.error)}</strong></button>
          <button type="button" className={`adm-tile adm-tile-btn${d.summary.counts.warn ? " warn" : ""}`} onClick={() => reset(() => setLevel("warn"))}><span>Warnings (24 h)</span><strong>{num(d.summary.counts.warn)}</strong></button>
          <div className="adm-tile"><span>Events kept</span><strong>{num(d.summary.kept)}</strong><small>newest {num(d.summary.size)}{d.summary.oldest ? ` · since ${when(d.summary.oldest)}` : ""}</small></div>
        </div>
      )}
      {d?.summary.top.length > 0 && (
        <section className="adm-card">
          <h2>Most frequent warnings and errors (24 h)</h2>
          <div className="adm-chips">{d.summary.top.map(t => (
            <button key={t.level + t.event} type="button" className={`adm-chip${event === t.event ? " on" : ""}`} onClick={() => reset(() => setEvent(event === t.event ? "" : t.event))} title={EVENT_HELP[t.event] || ""}>
              <span className={`adm-dot ${t.level === "error" ? "bad" : "warn"}`} />{t.event} · {num(t.count)}
            </button>
          ))}</div>
        </section>
      )}
      <section className="adm-card adm-filter-card">
        <div className="adm-filter-row">
          <div className="adm-chips" role="group" aria-label="Level">{LEVELS.map(([v, t]) => <button key={v} type="button" className={`adm-chip${level === v ? " on" : ""}`} aria-pressed={level === v} onClick={() => reset(() => setLevel(v))}>{t}</button>)}</div>
          <label>Event starts with<input value={event} onChange={e => reset(() => setEvent(e.target.value.replace(/[^a-z_.]/g, "")))} placeholder="payment." /></label>
          <form className="adm-search" onSubmit={e => { e.preventDefault(); reset(() => setSearch(q.trim())); }}>
            <label>Contains<input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="error code, status, partner…" /></label>
            <button type="submit" className="adm-btn adm-btn-quiet">Search</button>
          </form>
        </div>
      </section>
      {!d ? <Loading state={state} /> : (
        <section className="adm-card">
          {!events.length ? <p className="adm-empty">No events match. {level !== "info" && "That is good news."}</p> : (
            <ul className="adm-log">{events.map(e => (
              <li key={e.id} className={`adm-log-row ${e.level}`}>
                <button type="button" className="adm-log-head" aria-expanded={open === e.id} onClick={() => setOpen(open === e.id ? null : e.id)}>
                  <span className={`adm-pill ${e.level === "error" ? "bad" : e.level === "warn" ? "warn" : "muted"}`}>{e.level}</span>
                  <span className="adm-mono">{e.event}</span>
                  <span className="adm-muted adm-small adm-log-time">{when(e.time)}</span>
                </button>
                {open === e.id && (
                  <div className="adm-log-body">
                    {EVENT_HELP[e.event] && <p className="adm-small">{EVENT_HELP[e.event]}</p>}
                    <pre className="adm-pre">{JSON.stringify(e.meta, null, 2)}</pre>
                  </div>
                )}
              </li>
            ))}</ul>
          )}
          {events.length >= 200 && <p><button type="button" className="adm-btn adm-btn-quiet" onClick={loadOlder}>Load older</button></p>}
        </section>
      )}
    </>
  );
}
