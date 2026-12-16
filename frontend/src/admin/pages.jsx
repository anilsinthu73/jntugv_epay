import React, { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { adminApi, errorText } from "./adminApi";
import { useAdminData, inr, num, when, istDate } from "./useAdminData";
import { BarChart } from "./BarChart";

const STATUSES = ["SUCCESS", "PENDING", "INITIATED", "FAILED", "CANCELLED", "EXPIRED", "REFUNDED"];
const STATUS_TONE = { SUCCESS: "good", PENDING: "warn", INITIATED: "info", FAILED: "bad", CANCELLED: "muted", EXPIRED: "muted", REFUNDED: "info" };
const label = s => String(s || "—").replaceAll("_", " ").toLowerCase().replace(/^\w/, c => c.toUpperCase());

const SCOPE_NAMES = { SPECIAL_SUPPLEMENTARY: "Special supplementary", CERTIFICATE: "Degree certificate", PROGRAMME: "CPDFCI programme" };
export const scopeName = s => SCOPE_NAMES[s] || label(s);

// SBI clearance stages of a paid (SUCCESS) payment; the backend sends { key, label, tone, note } per payment.
const STAGES = [
  ["SUCCESSFUL", "Payment successful", "info", "SBI confirmed the payment; clearing has not started yet."],
  ["CLEARING", "In clearing", "info", "Comes right after payment success; settlement to the University account is under way."],
  ["HOLD", "On hold (risk check)", "warn", "SBI is holding it because of a high-risk check (RFC); settlement waits until SBI releases it."],
  ["SIGHTED", "Sighted in reconciliation", "info", "SBI received the gateway's reconciliation file, the day after the transaction."],
  ["SETTLED", "Settled", "good", "Settled."],
  ["PAID_OUT", "Paid out", "good", "Paid out to the University account."],
];
export const Clearance = ({ c }) => c ? <span className={`adm-pill ${c.tone || "muted"}`} title={c.note}>{c.label}</span> : null;

export const Status = ({ value }) => <span className={`adm-pill ${STATUS_TONE[value] || "muted"}`}>{label(value)}</span>;
export const Loading = ({ state }) => state.error ? <p className="adm-error" role="alert">{state.error} <button type="button" className="adm-link" onClick={state.reload}>Retry</button></p> : <p className="adm-muted">Loading…</p>;
export const PageHead = ({ title, children }) => <div className="adm-head"><h1>{title}</h1><div className="adm-head-actions">{children}</div></div>;

function Tile({ label: name, value, note, tone }) {
  return <div className={`adm-tile${tone ? ` ${tone}` : ""}`}><span>{name}</span><strong>{value}</strong>{note && <small>{note}</small>}</div>;
}

/* ---------------------------- overview ---------------------------- */

export function Overview() {
  const state = useAdminData(() => adminApi.overview(), [], { refreshMs: 60000 });
  const d = state.data;
  if (!d) return <><PageHead title="Overview" /><Loading state={state} /></>;
  const p = d.payments, m = d.portal.maintenance;
  const paid = period => p[period].SUCCESS || { count: 0, amount: 0 };
  const unpaid = period => ["FAILED", "CANCELLED", "EXPIRED"].reduce((a, s) => a + (p[period][s]?.count || 0), 0);
  const missRate = d.traffic.hits ? Math.round((d.traffic.misses / d.traffic.hits) * 100) : 0;
  return (
    <>
      <PageHead title="Overview"><button type="button" className="adm-btn adm-btn-quiet" onClick={state.reload}>Refresh</button></PageHead>
      {(m.active || !d.portal.paymentsEnabled) && (
        <div className="adm-banner bad" role="status"><strong>Payments are paused.</strong> {m.active ? `${m.message} (${m.source === "manual" ? `switched on by ${m.by || "an admin"}` : `scheduled until ${when(m.until)}`})` : "PAYMENTS_ENABLED is off in backend/.env."} <Link to="/admin/maintenance">Maintenance</Link></div>
      )}
      {!m.active && m.next && <div className="adm-banner warn" role="status">Next maintenance: <strong>{m.next.title}</strong>, {when(m.next.starts_at)} to {when(m.next.ends_at)}.</div>}
      {d.clearance?.hold > 0 && <div className="adm-banner warn" role="status"><strong>{num(d.clearance.hold)} paid {d.clearance.hold === 1 ? "payment is" : "payments are"} on hold at SBI</strong> (high-risk check). They are successful but not settled until SBI releases them. <Link to="/admin/payments?stage=HOLD">See them</Link></div>}
      <div className="adm-tiles">
        <Tile label="Paid today (24 h)" value={inr(paid("day").amount)} note={`${num(paid("day").count)} payments`} />
        <Tile label="Paid, last 7 days" value={inr(paid("week").amount)} note={`${num(paid("week").count)} payments`} />
        <Tile label="Paid, last 30 days" value={inr(paid("month").amount)} note={`${num(paid("month").count)} payments · ${num(unpaid("month"))} not completed`} />
        <Tile label="Open payments" value={num(p.open)} note="started or awaiting SBI" />
        <Tile label="API requests (24 h)" value={num(d.traffic.hits)} note={`${num(d.traffic.misses)} misses (${missRate}%) · ${num(d.traffic.errors)} server errors`} tone={d.traffic.errors ? "warn" : null} />
        <Tile label="Paid, not settled yet (30 days)" value={inr(d.clearance?.amount || 0)} note={`${num(d.clearance?.unsettled || 0)} payments in clearing with SBI`} />
        <Tile label="Pending > 7 days" value={num(p.stalePending)} note="reconcile with SBI" tone={p.stalePending ? "warn" : null} />
      </div>
      <div className="adm-grid2">
        <section className="adm-card">
          <h2>Latest payments</h2>
          <table className="adm-table"><thead><tr><th>Time</th><th>For</th><th className="num">Amount</th><th>Status</th></tr></thead>
            <tbody>{d.recent.map(r => (
              <tr key={r.merchantTxnId}><td><Link to={`/admin/payments/${r.merchantTxnId}`}>{when(r.createdAt)}</Link></td>
                <td>{label(r.payment_category)}{r.partner_id ? <small className="adm-muted"> · {r.partner_id}</small> : null}</td>
                <td className="num">{inr(r.amount)}</td><td><Status value={r.status} /></td></tr>
            ))}</tbody></table>
          <p><Link to="/admin/payments">All payments →</Link></p>
        </section>
        <section className="adm-card">
          <h2>Portal</h2>
          <dl className="adm-dl">
            <dt>Payments</dt><dd>{d.portal.paymentsEnabled && !m.active ? <span className="adm-pill good">Open</span> : <span className="adm-pill bad">Paused</span>}</dd>
            <dt>Public forms open</dt><dd>{d.portal.publicServices.length ? d.portal.publicServices.map(label).join(", ") : "None (partner portals only)"}</dd>
            <dt>Partner portals</dt><dd>{d.portal.partners.map(x => <span key={x.id} className={`adm-pill ${x.connected ? "good" : "muted"}`}>{x.id}{x.connected ? "" : " · no keys"}</span>)}</dd>
            <dt>Email</dt><dd>{d.portal.mail.enabled ? <span className="adm-pill good">Set up</span> : <span className="adm-pill warn">Not set up</span>}</dd>
          </dl>
        </section>
      </div>
    </>
  );
}

/* ---------------------------- payments ---------------------------- */

// What each status means for a team checking its students' payments.
function StatusGuide() {
  return (
    <section className="adm-card adm-guide">
      <h2>What the status means</h2>
      <dl className="adm-dl">
        <dt><Status value="SUCCESS" /></dt><dd>Paid. SBI has confirmed the payment; the student has paid. Below it, SBI's clearance stage. Every stage is a successful payment (SBI: status SUCCESS):
          <ul className="adm-stages">{STAGES.map(([key, name, tone, note]) => <li key={key}><span className={`adm-pill ${tone}`}>{name}</span> {note}</li>)}</ul></dd>
        <dt><Status value="PENDING" /></dt><dd>Awaiting SBI's final result. The portal re-checks with SBI automatically; the student should not pay again.</dd>
        <dt><Status value="INITIATED" /></dt><dd>Started. The student opened the SBI page but has not finished; closed automatically if never paid.</dd>
        <dt><Status value="FAILED" /> <Status value="CANCELLED" /> <Status value="EXPIRED" /></dt><dd>Not paid. The student may pay again.</dd>
      </dl>
    </section>
  );
}

export function Payments({ user }) {
  const scope = user?.payment_scope;
  const [params, setParams] = useSearchParams();
  const filters = { from: params.get("from") || istDate(-29), to: params.get("to") || istDate(0), status: params.get("status") || "", stage: params.get("stage") || "", category: params.get("category") || "", partner: params.get("partner") || "", q: params.get("q") || "", page: params.get("page") || "1" };
  const query = Object.fromEntries(Object.entries(filters).filter(([, v]) => v));
  const state = useAdminData(() => adminApi.payments(query), [params.toString()]);
  const [q, setQ] = useState(filters.q);
  const update = (k, v) => { const next = new URLSearchParams(params); v ? next.set(k, v) : next.delete(k); if (k !== "page") next.delete("page"); setParams(next); };
  const d = state.data;
  return (
    <>
      <PageHead title={scope ? `${scopeName(scope)} payments` : "Payments"}>
        {scope && <a className="adm-btn" href={adminApi.paymentsCsvUrl({ from: filters.from, to: filters.to, status: "SUCCESS" })}>Download completed (CSV)</a>}
        {scope && <a className="adm-btn adm-btn-quiet" href={adminApi.paymentsCsvUrl({ from: filters.from, to: filters.to, ...(filters.status ? { status: filters.status } : {}) })}>Download list (CSV)</a>}
      </PageHead>
      {scope && <StatusGuide />}
      <div className="adm-filters">
        <label>From<input type="date" value={filters.from} max={filters.to} onChange={e => update("from", e.target.value)} /></label>
        <label>To<input type="date" value={filters.to} min={filters.from} onChange={e => update("to", e.target.value)} /></label>
        <label>Status<select value={filters.status} onChange={e => update("status", e.target.value)}><option value="">All</option>{STATUSES.map(s => <option key={s} value={s}>{label(s)}</option>)}</select></label>
        <label>Clearance<select value={filters.stage} onChange={e => update("stage", e.target.value)}><option value="">All</option><option value="UNSETTLED">Paid, not settled yet</option>{STAGES.map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></label>
        {!scope && <label>Source<select value={filters.partner} onChange={e => update("partner", e.target.value)}><option value="">All</option><option value="NONE">This portal's forms</option><option value="EXAMS">EXAMS</option><option value="SPLSUPPLE">SPLSUPPLE</option><option value="CPDFCI">CPDFCI</option></select></label>}
        <form onSubmit={e => { e.preventDefault(); update("q", q.trim()); }} className="adm-search">
          <label>Search<input value={q} onChange={e => setQ(e.target.value)} placeholder="Order no., ATRN, roll, name, application no." /></label>
          <button type="submit" className="adm-btn">Search</button>
        </form>
      </div>
      {!d ? <Loading state={state} /> : (
        <section className="adm-card">
          <p className="adm-muted">{num(d.total)} payments from {d.from} to {d.to}. Email and mobile are masked.</p>
          <div className="adm-table-wrap"><table className="adm-table">
            <thead><tr><th>Created</th><th>Order no.</th><th>Name / roll</th><th>For</th><th>Source</th><th className="num">Amount</th><th>Status</th><th>ATRN</th></tr></thead>
            <tbody>{d.rows.map(r => (
              <tr key={r.merchantTxnId}>
                <td>{when(r.createdAt)}</td>
                <td><Link to={`/admin/payments/${r.merchantTxnId}`} className="adm-mono">{r.merchantTxnId}</Link></td>
                <td>{r.student_name}<br /><small className="adm-muted">{r.student_roll}</small></td>
                <td>{label(r.payment_category)}<br /><small className="adm-muted">{label(r.payment_type)}</small></td>
                <td>{r.partner_id || "Portal"}{r.partner_ref && <><br /><small className="adm-muted">{r.partner_ref}</small></>}</td>
                <td className="num">{inr(r.amount)}</td>
                <td><Status value={r.status} />{r.clearance ? <><br /><Clearance c={r.clearance} /></> : r.bank_stage && <><br /><small className="adm-muted">{r.bank_stage}</small></>}</td>
                <td className="adm-mono">{r.bankTxnId || "—"}</td>
              </tr>
            ))}</tbody>
          </table></div>
          {d.total > d.size && (
            <div className="adm-pager">
              <button type="button" className="adm-btn adm-btn-quiet" disabled={d.page <= 1} onClick={() => update("page", String(d.page - 1))}>← Newer</button>
              <span>Page {d.page} of {Math.ceil(d.total / d.size)}</span>
              <button type="button" className="adm-btn adm-btn-quiet" disabled={d.page * d.size >= d.total} onClick={() => update("page", String(d.page + 1))}>Older →</button>
            </div>
          )}
        </section>
      )}
    </>
  );
}

export function PaymentDetail({ user }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const state = useAdminData(() => adminApi.payment(id), [id]);
  const [check, setCheck] = useState(null);
  const recheck = async () => {
    setCheck({ busy: true });
    try { setCheck(await adminApi.verifyPayment(id)); state.reload(); } catch (err) { setCheck({ error: errorText(err) }); }
  };
  if (!state.data) return <><PageHead title="Payment" /><Loading state={state} /></>;
  const { order: o, bank, clearance } = state.data;
  const rows = [
    ["Order no.", <span className="adm-mono">{o.merchantTxnId}</span>], ["Status", <Status value={o.status} />],
    ["Clearance (SBI)", clearance ? <><Clearance c={clearance} /> <small className="adm-muted">{clearance.note}</small></> : "—"],
    ["SBI status", bank?.bankStatus ? `${bank.bankStatus}${bank.statusDescription ? ` · ${bank.statusDescription}` : ""}` : bank?.statusDescription || "—"],
    ["Last checked with SBI", bank?.verifiedAt ? when(bank.verifiedAt) : "—"], ["Amount", inr(o.amount)],
    ["ATRN (SBI reference)", o.bankTxnId || "—"], ["Pay mode", o.payment_mode || "—"], ["Category", `${label(o.payment_category)} · ${label(o.payment_type)}`],
    ["Course", o.course || "—"], ["Remarks", o.remarks || "—"], ["Name", o.student_name], ["Roll / application no.", o.student_roll],
    ["Email", o.email || "—"], ["Mobile", o.mobile || "—"], ["College", [o.college_code, o.college_name].filter(Boolean).join(" · ") || "—"],
    ["Source", o.partner_id ? `${o.partner_id} · ${o.partner_ref}` : "This portal's form"], ["Created", when(o.createdAt)], ["Last change", when(o.updatedAt)],
  ];
  return (
    <>
      <PageHead title="Payment">
        <button type="button" className="adm-btn adm-btn-quiet" onClick={() => navigate(-1)}>← Back</button>
        {user.role === "admin" && <button type="button" className="adm-btn" onClick={recheck} disabled={check?.busy}>{check?.busy ? "Asking SBI…" : "Re-check with SBI"}</button>}
      </PageHead>
      {check && !check.busy && (
        <div className={`adm-banner ${check.error ? "bad" : "info"}`} role="status">
          {check.error || (check.after === check.before
            ? `SBI ${check.bankRecord ? "confirms" : "has no record of this order;"} status ${label(check.after)}.${check.error ? "" : ""}`
            : `Status changed from ${label(check.before)} to ${label(check.after)} per SBI.`)}
        </div>
      )}
      <div className="adm-grid2">
        <section className="adm-card"><dl className="adm-dl">{rows.map(([k, v]) => <React.Fragment key={k}><dt>{k}</dt><dd>{v}</dd></React.Fragment>)}</dl></section>
        <section className="adm-card">
          <h2>As reported by SBI</h2>
          {bank ? <dl className="adm-dl">{Object.entries(bank).filter(([k]) => k !== "source").map(([k, v]) => <React.Fragment key={k}><dt>{label(k)}</dt><dd>{String(v ?? "—")}</dd></React.Fragment>)}</dl>
            : <p className="adm-muted">No SBI verification stored yet.</p>}
        </section>
      </div>
    </>
  );
}

/* ---------------------------- reports ---------------------------- */

export function Reports({ user }) {
  const [range, setRange] = useState({ from: istDate(-29), to: istDate(0) });
  const state = useAdminData(() => adminApi.reports(range), [range.from, range.to]);
  const d = state.data;
  const preset = days => setRange({ from: istDate(-(days - 1)), to: istDate(0) });
  const totals = d ? d.byStatus.reduce((a, s) => ({ ...a, [s.status]: s }), {}) : {};
  return (
    <>
      <PageHead title="Reports">
        {user.role === "admin" && <a className="adm-btn" href={adminApi.csvUrl({ ...range, status: "SUCCESS" })}>Download paid (CSV)</a>}
        {user.role === "admin" && <a className="adm-btn adm-btn-quiet" href={adminApi.csvUrl(range)}>All orders (CSV)</a>}
      </PageHead>
      <div className="adm-filters">
        <label>From<input type="date" value={range.from} max={range.to} onChange={e => setRange(r => ({ ...r, from: e.target.value }))} /></label>
        <label>To<input type="date" value={range.to} min={range.from} onChange={e => setRange(r => ({ ...r, to: e.target.value }))} /></label>
        <div className="adm-chips">{[[7, "7 days"], [30, "30 days"], [90, "90 days"], [365, "1 year"]].map(([n, t]) => <button key={n} type="button" className="adm-chip" onClick={() => preset(n)}>{t}</button>)}</div>
      </div>
      {!d ? <Loading state={state} /> : (
        <>
          <div className="adm-tiles">
            <Tile label="Collected" value={inr(totals.SUCCESS?.amount)} note={`${num(totals.SUCCESS?.orders)} paid orders`} />
            <Tile label="Not completed" value={num(["FAILED", "CANCELLED", "EXPIRED"].reduce((a, s) => a + (totals[s]?.orders || 0), 0))} note="failed, cancelled or expired" />
            <Tile label="Still open" value={num((totals.INITIATED?.orders || 0) + (totals.PENDING?.orders || 0))} note="started or pending at SBI" />
            <Tile label="Refunded" value={inr(totals.REFUNDED?.amount)} note={`${num(totals.REFUNDED?.orders)} orders`} />
          </div>
          <section className="adm-card">
            <BarChart title={`Amount collected per day (${d.from} to ${d.to})`} series={[{ name: "Collected" }]} format={inr}
              rows={d.byDay.map(r => ({ label: String(r.day).slice(5), values: [r.amount] }))} />
          </section>
          <div className="adm-grid2">
            <ReportTable title="By fee category" rows={d.byCategory} first="category" />
            <ReportTable title="By source" rows={d.byPartner} first="partner" />
            <ReportTable title="Paid, by pay mode" rows={d.byMode} first="mode" />
            <section className="adm-card"><h2>Paid, by clearance (SBI)</h2><table className="adm-table"><thead><tr><th>Stage</th><th className="num">Orders</th><th className="num">Amount</th></tr></thead>
              <tbody>{(d.byStage || []).map(r => <tr key={r.stage || "none"}><td>{r.clearance ? <Clearance c={r.clearance} /> : <span className="adm-muted">Not checked yet</span>}</td><td className="num">{num(r.orders)}</td><td className="num">{inr(r.amount)}</td></tr>)}</tbody></table></section>
            <section className="adm-card"><h2>By status</h2><table className="adm-table"><thead><tr><th>Status</th><th className="num">Orders</th><th className="num">Amount</th></tr></thead>
              <tbody>{d.byStatus.map(r => <tr key={r.status}><td><Status value={r.status} /></td><td className="num">{num(r.orders)}</td><td className="num">{inr(r.amount)}</td></tr>)}</tbody></table></section>
          </div>
        </>
      )}
    </>
  );
}

function ReportTable({ title, rows, first }) {
  return (
    <section className="adm-card"><h2>{title}</h2>
      {!rows.length ? <p className="adm-muted">None.</p> : (
        <table className="adm-table"><thead><tr><th>{label(first)}</th><th className="num">Orders</th>{rows[0].paid !== undefined && <th className="num">Paid</th>}<th className="num">Amount{rows[0].paid !== undefined ? " paid" : ""}</th></tr></thead>
          <tbody>{rows.map(r => <tr key={r[first]}><td>{label(r[first])}</td><td className="num">{num(r.orders)}</td>{r.paid !== undefined && <td className="num">{num(r.paid)}</td>}<td className="num">{inr(r.amount)}</td></tr>)}</tbody></table>
      )}
    </section>
  );
}

/* ---------------------------- API traffic ---------------------------- */

const ROUTE_NAMES = {
  "payment.initiate": "Start payment (public form)", "partner.initiate": "Start payment (partner portal)", "payment.checkout": "Payment page",
  "payment.checkout.cancel": "Cancel on payment page", "payment.success": "Return from SBI (success)", "payment.failure": "Return from SBI (failure)",
  "payment.return": "Return from SBI", "payment.callback": "SBI callback", "payment.sbipush-response": "SBI push", "payment.payment-response": "Receipt",
  "payment.status": "Receipt status", "payment.partner.status": "Partner status check", "payment.partner.jwks.json": "Public keys (JWKS)",
  "system.services": "Open services", "system.maintenance": "Maintenance notice", "system.health": "Health check", unmatched: "Unknown address (404)",
};

export function Traffic() {
  const [hours, setHours] = useState(24);
  const state = useAdminData(() => adminApi.metrics(hours), [hours], { refreshMs: 60000 });
  const d = state.data;
  const fmtBucket = b => hours <= 24 ? new Date(b).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" }) : String(b).slice(5, 10);
  const total = d ? d.routes.reduce((a, r) => a + r.hits, 0) : 0;
  const misses = d ? d.routes.reduce((a, r) => a + r.client_errors + r.server_errors, 0) : 0;
  return (
    <>
      <PageHead title="API traffic">
        <div className="adm-chips">{[[24, "24 hours"], [168, "7 days"], [720, "30 days"]].map(([h, t]) => <button key={h} type="button" className={`adm-chip${hours === h ? " on" : ""}`} aria-pressed={hours === h} onClick={() => setHours(h)}>{t}</button>)}</div>
      </PageHead>
      <p className="adm-muted">Hits are answered requests (status below 400); misses are refused or failed ones (4xx client errors, 5xx server errors). Counts only; no addresses or personal data are stored.</p>
      {!d ? <Loading state={state} /> : (
        <>
          <div className="adm-tiles">
            <Tile label="Requests" value={num(total)} />
            <Tile label="Hits" value={num(total - misses)} note={total ? `${Math.round(((total - misses) / total) * 100)}%` : null} />
            <Tile label="Misses" value={num(misses)} note={total ? `${Math.round((misses / total) * 100)}%` : null} />
            <Tile label="Server errors (5xx)" value={num(d.routes.reduce((a, r) => a + r.server_errors, 0))} tone={d.routes.some(r => r.server_errors) ? "warn" : null} />
          </div>
          <section className="adm-card">
            <BarChart title={hours <= 24 ? "Requests per hour" : "Requests per day"} series={[{ name: "Hits" }, { name: "Misses" }]}
              rows={d.series.map(s => ({ label: fmtBucket(s.bucket), values: [s.hits - s.misses, s.misses] }))} />
          </section>
          <section className="adm-card"><h2>By endpoint</h2>
            <div className="adm-table-wrap"><table className="adm-table"><thead><tr><th>Endpoint</th><th className="num">Requests</th><th className="num">Hits</th><th className="num">4xx</th><th className="num">5xx</th><th className="num">Avg ms</th><th className="num">Max ms</th></tr></thead>
              <tbody>{d.routes.map(r => <tr key={r.route}><td>{ROUTE_NAMES[r.route] || r.route}<br /><small className="adm-muted adm-mono">{r.route}</small></td><td className="num">{num(r.hits)}</td><td className="num">{num(r.ok)}</td><td className="num">{num(r.client_errors)}</td><td className={`num${r.server_errors ? " adm-bad" : ""}`}>{num(r.server_errors)}</td><td className="num">{num(r.avg_ms)}</td><td className="num">{num(r.max_ms)}</td></tr>)}</tbody></table></div>
          </section>
          <section className="adm-card"><h2>Misses by reason</h2>
            {!d.codes.length ? <p className="adm-muted">No misses in this period.</p> : (
              <table className="adm-table"><thead><tr><th>Endpoint</th><th>Status</th><th>Reason code</th><th className="num">Count</th></tr></thead>
                <tbody>{d.codes.map(c => <tr key={`${c.route}${c.status}${c.code}`}><td>{ROUTE_NAMES[c.route] || c.route}</td><td>{c.status}</td><td className="adm-mono">{c.code || "—"}</td><td className="num">{num(c.hits)}</td></tr>)}</tbody></table>
            )}
          </section>
        </>
      )}
    </>
  );
}

/* ---------------------------- partners ---------------------------- */

const short = kid => (kid ? `${kid.slice(0, 8)}…` : "—");

export function Partners() {
  const state = useAdminData(() => adminApi.partners(), [], { refreshMs: 60000 });
  const d = state.data;
  return (
    <>
      <PageHead title="Partner connections"><button type="button" className="adm-btn adm-btn-quiet" onClick={state.reload}>Refresh</button></PageHead>
      {!d ? <Loading state={state} /> : (
        <>
          <section className="adm-card">
            <h2>This portal's keys</h2>
            <p className="adm-muted">Published at /api/payment/partner/jwks.json. Signing: {d.pay.sign.map(k => `${short(k.kid)} (${k.slot})`).join(", ") || "missing"} · Encryption: {d.pay.enc.map(k => `${short(k.kid)} (${k.slot})`).join(", ") || "missing"}</p>
            {d.unknownPartnerRequests > 0 && <p className="adm-banner warn">{num(d.unknownPartnerRequests)} requests in the last 7 days named a partner ID that does not exist.</p>}
          </section>
          <div className="adm-partners">
            {d.partners.map(p => {
              const o = p.week.orders;
              return (
                <section key={p.id} className="adm-card">
                  <h2>{p.name} <span className={`adm-pill ${p.connected ? "good" : p.keyError ? "bad" : "muted"}`}>{p.connected ? "Connected" : p.keyError ? "Key problem" : "No keys installed"}</span></h2>
                  <dl className="adm-dl">
                    <dt>Partner ID</dt><dd className="adm-mono">{p.id}</dd>
                    <dt>Collects</dt><dd>{p.categories.map(label).join(", ")}</dd>
                    <dt>Return address</dt><dd className="adm-mono">{p.returnOrigin}</dd>
                    <dt>Their keys</dt><dd>{p.keys ? <>sign {p.keys.sign.map(k => `${short(k.kid)} (${k.slot})`).join(", ")}<br />enc {p.keys.enc.map(k => `${short(k.kid)} (${k.slot})`).join(", ")}</> : p.keyError || "Not installed: requests are refused."}</dd>
                    <dt>Last request</dt><dd>{when(p.week.lastSeen)}</dd>
                    <dt>Last order / paid</dt><dd>{when(p.lastOrder)} / {when(p.lastPaid)}</dd>
                    <dt>Last 7 days</dt><dd>{num(p.week.requests)} requests · {num(p.week.ok)} accepted · <span className={p.week.authFailures ? "adm-bad" : ""}>{num(p.week.authFailures)} key/signature failures</span></dd>
                    <dt>Orders (7 days)</dt><dd>{Object.keys(o).length ? Object.entries(o).map(([s, n]) => <span key={s} className="adm-inline"><Status value={s} /> {num(n)}</span>) : "None"}{p.week.paidAmount ? ` · ${inr(p.week.paidAmount)} paid` : ""}</dd>
                  </dl>
                  <Link to={`/admin/payments?partner=${p.id}`}>Their payments →</Link>
                </section>
              );
            })}
          </div>
          <p className="adm-muted">Keys are installed on the server with backend/scripts/partner-keys.js (docs/partner-key-policy.md). Failures by reason: <Link to="/admin/traffic">API traffic</Link>.</p>
        </>
      )}
    </>
  );
}
