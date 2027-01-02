import React, { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { adminApi, errorText } from "./adminApi";
import { useAdminData, inr, num, when, istDate } from "./useAdminData";
import { BarChart } from "./BarChart";
import { BucketDetail, bucketText, routeName, reason } from "./trafficDetail";
import { DEGREE_DOCUMENTS } from "../config/catalog";

// EXPIRED orders (never reached SBI) are not listed; see LISTED_STATUSES in adminController.js.
const STATUSES = ["SUCCESS", "PENDING", "INITIATED", "FAILED", "CANCELLED", "REFUNDED"];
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

// Partner test payment (Rs.1-10): a real SBI payment that is never counted as the fee.
export const TestBadge = ({ on }) => on ? <span className="adm-pill test" title="Partner test payment (Rs 1-10): real SBI money, not a fee payment">TEST</span> : null;
const TEST_VIEWS = [["live", "Live payments"], ["test", "Test payments"], ["all", "All"]];

export const Status = ({ value }) => <span className={`adm-pill ${STATUS_TONE[value] || "muted"}`}>{label(value)}</span>;
export const Loading = ({ state }) => state.error ? <p className="adm-error" role="alert">{state.error} <button type="button" className="adm-link" onClick={state.reload}>Retry</button></p> : <p className="adm-muted">Loading…</p>;
export const PageHead = ({ title, children }) => <div className="adm-head"><h1>{title}</h1><div className="adm-head-actions">{children}</div></div>;

function Tile({ label: name, value, note, tone }) {
  return <div className={`adm-tile${tone ? ` ${tone}` : ""}`}><span>{name}</span><strong>{value}</strong>{note && <small>{note}</small>}</div>;
}

// The three payout categories of paid orders (backend utils/sbiStatus.js PAYOUT_CATEGORIES): key, name, tone,
// the clearance filter that lists them, and what it means.
const PAYOUT = [
  ["PAID_OUT", "Paid out to University account", "good", "PAID_OUT", "SBI has processed the payout"],
  ["AWAITING_PAYOUT", "Settled, awaiting payout", "info", "SETTLED", "settled by SBI, payout to come"],
  ["IN_PROCESS", "In process", "warn", "UNSETTLED", "successful, SBI settlement not complete"],
];
const PAYOUT_NAME = Object.fromEntries(PAYOUT.map(([k, n]) => [k, n]));
/** Three tiles: paid out, awaiting payout, in process. link(stage) gives each tile's list, if any. */
function PayoutTiles({ totals, link }) {
  return (
    <div className="adm-tiles adm-payout" role="group" aria-label="Paid payments by payout">
      {PAYOUT.map(([key, name, tone, stage, note]) => {
        const t = totals?.[key] || { count: 0, amount: 0 };
        const body = <><span>{name}</span><strong>{inr(t.amount)}</strong><small>{num(t.count)} {t.count === 1 ? "payment" : "payments"} · {note}</small></>;
        return link ? <Link key={key} className={`adm-tile ${tone}`} to={link(stage)}>{body}</Link> : <div key={key} className={`adm-tile ${tone}`}>{body}</div>;
      })}
    </div>
  );
}

/* ---------------------------- overview ---------------------------- */

export function Overview() {
  const state = useAdminData(() => adminApi.overview(), [], { refreshMs: 60000 });
  const d = state.data;
  if (!d) return <><PageHead title="Overview" /><Loading state={state} /></>;
  const p = d.payments, m = d.portal.maintenance;
  const paid = period => p[period].SUCCESS || { count: 0, amount: 0 };
  const unpaid = period => ["FAILED", "CANCELLED"].reduce((a, s) => a + (p[period][s]?.count || 0), 0);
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
        <Tile label="Pending > 7 days" value={num(p.stalePending)} note="reconcile with SBI" tone={p.stalePending ? "warn" : null} />
      </div>
      <h2 className="adm-section-title">Paid in the last 30 days, by payout (SBI)</h2>
      <PayoutTiles totals={d.payout} link={stage => `/admin/payments?${new URLSearchParams({ from: istDate(-29), to: istDate(0), status: "SUCCESS", stage })}`} />
      {d.tests?.orders > 0 && (
        <p className="adm-test-note">Not counted above: <strong>{num(d.tests.orders)} partner test {d.tests.orders === 1 ? "payment" : "payments"}</strong> in the last 30 days ({num(d.tests.paid)} paid, {inr(d.tests.amount)}). <Link to="/admin/payments?test=test">See test payments</Link></p>
      )}
      <div className="adm-grid2">
        <section className="adm-card">
          <h2>Latest payments</h2>
          <table className="adm-table"><thead><tr><th>Time</th><th>For</th><th className="num">Amount</th><th>Status</th></tr></thead>
            <tbody>{d.recent.map(r => (
              <tr key={r.merchantTxnId}><td><Link to={`/admin/payments/${r.merchantTxnId}`}>{when(r.createdAt)}</Link></td>
                <td>{label(r.payment_category)}{r.partner_id ? <small className="adm-muted"> · {r.partner_id}</small> : null}</td>
                <td className="num">{inr(r.amount)}</td><td><Status value={r.status} /> <TestBadge on={r.is_test} /></td></tr>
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
        <dt><Status value="PENDING" /></dt><dd>Awaiting SBI's final result, for example a NEFT/RTGS transfer SBI has booked ("Transaction Booked") but not yet received. The portal re-checks with SBI automatically; the student should not pay again.</dd>
        <dt><Status value="INITIATED" /></dt><dd>Started. The student opened the SBI page but has not finished; closed automatically if never paid.</dd>
        <dt><Status value="FAILED" /> <Status value="CANCELLED" /></dt><dd>Not paid. The student may pay again. Orders that never reached SBI (expired) are not listed.</dd>
      </dl>
    </section>
  );
}

const SOURCES = [["NONE", "This portal's forms"], ["EXAMS", "EXAMS"], ["SPLSUPPLE", "SPLSUPPLE"], ["CPDFCI", "CPDFCI"]];
const MODES = { UPI: "UPI", NB: "Net banking", DC: "Debit card", CC: "Credit card", NONE: "Not paid yet" };
const SORT_NAMES = [["newest", "Newest first"], ["oldest", "Oldest first"], ["amount_desc", "Highest amount"], ["amount_asc", "Lowest amount"]];
const FILTER_KEYS = ["status", "stage", "category", "cert", "partner", "mode", "min", "max", "q"];
// The 23 certificate types partners may send, by name, for the Certificate type filter.
const CERT_TYPES = Object.entries(DEGREE_DOCUMENTS).map(([code, d]) => [code, d.name]).sort((a, b) => a[1].localeCompare(b[1]));
const SEARCH_BY = [["all", "Anything"], ["roll", "Roll / application no."], ["name", "Student name"]];

// Date presets in India time: [label, from, to].
function presets() {
  const today = istDate(0);
  const [y, m] = today.split("-").map(Number);
  const first = (yy, mm) => `${yy}-${String(mm).padStart(2, "0")}-01`;
  const lastOf = (yy, mm) => new Date(Date.UTC(yy, mm, 0)).toISOString().slice(0, 10);
  const pm = m === 1 ? [y - 1, 12] : [y, m - 1];
  return [["Today", today, today], ["7 days", istDate(-6), today], ["30 days", istDate(-29), today], ["90 days", istDate(-89), today],
    ["This month", first(y, m), today], ["Last month", first(...pm), lastOf(...pm)]];
}

/** Copies text to the clipboard; shows "Copied" for a moment. */
export function Copy({ text, title = "Copy" }) {
  const [done, setDone] = useState(false);
  if (!text) return null;
  const copy = async e => {
    e.preventDefault(); e.stopPropagation();
    try { await navigator.clipboard.writeText(text); } catch {
      const t = document.createElement("textarea"); t.value = text; document.body.appendChild(t); t.select(); document.execCommand("copy"); t.remove();
    }
    setDone(true); setTimeout(() => setDone(false), 1200);
  };
  return <button type="button" className="adm-copy" onClick={copy} title={title} aria-label={`${title}: ${text}`}>{done ? "Copied" : "Copy"}</button>;
}

export function Payments({ user }) {
  const scope = user?.payment_scope;
  const [params, setParams] = useSearchParams();
  const get = k => params.get(k) || "";
  const filters = { from: get("from") || istDate(-29), to: get("to") || istDate(0), status: get("status"), stage: get("stage"), category: get("category"), cert: get("cert"),
    partner: get("partner"), mode: get("mode"), min: get("min"), max: get("max"), q: get("q"), by: get("by") || "all", sort: get("sort") || "newest", size: get("size") || "25", page: get("page") || "1",
    test: get("test") || "live" };
  const query = Object.fromEntries(Object.entries(filters).filter(([k, v]) => v && !(k === "sort" && v === "newest") && !(k === "size" && v === "25") && !(k === "test" && v === "live") && !(k === "by" && (v === "all" || !filters.q))));
  const state = useAdminData(() => adminApi.payments(query), [params.toString()]);
  const [payoutRun, setPayoutRun] = useState(null);
  const askPayout = async () => {
    setPayoutRun({ busy: true });
    try { setPayoutRun(await adminApi.payoutCheck()); state.reload(); } catch (err) { setPayoutRun({ error: errorText(err) }); }
  };
  const [form, setForm] = useState({ q: filters.q, min: filters.min, max: filters.max });
  const [more, setMore] = useState(Boolean(filters.min || filters.max || filters.sort !== "newest" || filters.mode));
  const set = (changes) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) { if (v) next.set(k, v); else next.delete(k); }
    if (!("page" in changes)) next.delete("page");
    setParams(next);
  };
  const clearAll = () => { setForm({ q: "", min: "", max: "" }); setParams(new URLSearchParams(filters.from === istDate(-29) && filters.to === istDate(0) ? {} : { from: filters.from, to: filters.to })); };
  const d = state.data;
  const choices = d?.choices || { categories: [], modes: [] };
  const active = FILTER_KEYS.filter(k => filters[k]);
  const chipText = k => ({
    status: `Status: ${label(filters.status)}`, stage: `Clearance: ${filters.stage === "UNSETTLED" ? "not settled yet" : filters.stage === "NOT_PAID_OUT" ? "not paid out yet" : STAGES.find(x => x[0] === filters.stage)?.[1] || filters.stage}`,
    category: `Category: ${label(filters.category)}`, cert: `Certificate: ${DEGREE_DOCUMENTS[filters.cert]?.name || filters.cert}`, partner: `Source: ${SOURCES.find(x => x[0] === filters.partner)?.[1] || filters.partner}`,
    mode: `Pay mode: ${MODES[filters.mode] || filters.mode}`, min: `From ${inr(filters.min)}`, max: `Up to ${inr(filters.max)}`, q: `${{ roll: "Roll / application no.", name: "Name" }[filters.by] || "Search"}: "${filters.q}"`,
  })[k];
  const csv = extra => adminApi.paymentsCsvUrl(Object.fromEntries(Object.entries({ ...query, ...extra }).filter(([k, v]) => v && !["page", "size"].includes(k))));
  const canCsv = scope || user?.role === "admin";
  const sum = d?.summary || {};
  const count = (...st) => st.reduce((a, x) => a + (sum[x]?.count || 0), 0);
  const pages = d ? Math.max(1, Math.ceil(d.total / d.size)) : 1;
  return (
    <>
      <PageHead title={scope ? `${scopeName(scope)} payments` : "Payments"}>
        {canCsv && <a className="adm-btn" href={csv({})} title="Everything matching the filters below">{filters.test === "test" ? "Download test payments (CSV)" : "Download (CSV)"}</a>}
        {canCsv && filters.status !== "SUCCESS" && <a className="adm-btn adm-btn-quiet" href={csv({ status: "SUCCESS" })}>Paid only (CSV)</a>}
        {user?.role === "admin" && <button type="button" className="adm-btn adm-btn-quiet" disabled={payoutRun?.busy} onClick={askPayout} title="Ask SBI now about paid orders of the last 30 days that are not paid out yet">Ask SBI for payout status</button>}
        <button type="button" className="adm-btn adm-btn-quiet" onClick={state.reload}>Refresh</button>
      </PageHead>
      {scope && <StatusGuide />}
      <section className="adm-card adm-filter-card" aria-label="Filters">
        <div className="adm-filter-row">
          <div className="adm-chips adm-test-switch" role="group" aria-label="Live or test payments">
            {TEST_VIEWS.map(([v, t]) => <button key={v} type="button" className={`adm-chip${filters.test === v ? " on" : ""}${v === "test" ? " test" : ""}`} aria-pressed={filters.test === v} onClick={() => set({ test: v === "live" ? "" : v })}>{t}</button>)}
          </div>
        </div>
        <div className="adm-filter-row">
          <div className="adm-chips" role="group" aria-label="Date range">
            {presets().map(([name, from, to]) => {
              const on = filters.from === from && filters.to === to;
              return <button key={name} type="button" className={`adm-chip${on ? " on" : ""}`} aria-pressed={on} onClick={() => set({ from, to })}>{name}</button>;
            })}
          </div>
          <label>From<input type="date" value={filters.from} max={filters.to} onChange={e => set({ from: e.target.value })} /></label>
          <label>To<input type="date" value={filters.to} min={filters.from} onChange={e => set({ to: e.target.value })} /></label>
        </div>
        <div className="adm-filter-row">
          <label>Status<select value={filters.status} onChange={e => set({ status: e.target.value })}><option value="">All</option>{STATUSES.map(x => <option key={x} value={x}>{label(x)}</option>)}</select></label>
          <label>Clearance (SBI)<select value={filters.stage} onChange={e => set({ stage: e.target.value })}><option value="">All</option><option value="NOT_PAID_OUT">Paid, not paid out yet</option><option value="UNSETTLED">Paid, not settled yet</option>{STAGES.map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></label>
          {!scope && <label>Category<select value={filters.category} onChange={e => set({ category: e.target.value, ...(e.target.value !== "CERTIFICATE" ? { cert: "" } : {}) })}><option value="">All</option>{[...new Set([...choices.categories, filters.category].filter(Boolean))].map(c => <option key={c} value={c}>{label(c)}</option>)}</select></label>}
          {(!scope || scope === "CERTIFICATE") && (!filters.category || filters.category === "CERTIFICATE") && (
            <label>Certificate type<select value={filters.cert} onChange={e => set({ cert: e.target.value, ...(e.target.value && !scope ? { category: "CERTIFICATE" } : {}) })}>
              <option value="">All</option>{CERT_TYPES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}</select></label>
          )}
          {!scope && <label>Source<select value={filters.partner} onChange={e => set({ partner: e.target.value })}><option value="">All</option>{SOURCES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>}
          <form className="adm-search" onSubmit={e => { e.preventDefault(); set({ q: form.q.trim() }); }}>
            <label>Search by<select value={filters.by} onChange={e => set({ by: e.target.value === "all" ? "" : e.target.value, q: form.q.trim() })}>{SEARCH_BY.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
            <label>Search<input type="search" value={form.q} onChange={e => setForm(f => ({ ...f, q: e.target.value }))}
              placeholder={{ roll: "Roll or application no., e.g. 22VV5A1273", name: "Student name, or part of it" }[filters.by] || "Order no., ATRN, roll / application no., name"} /></label>
            <button type="submit" className="adm-btn">Search</button>
          </form>
        </div>
        <button type="button" className="adm-link adm-more" aria-expanded={more} onClick={() => setMore(m => !m)}>{more ? "Fewer filters" : "More filters: pay mode, amount, sort"}</button>
        {more && (
          <form className="adm-filter-row" onSubmit={e => { e.preventDefault(); set({ min: form.min, max: form.max }); }}>
            <label>Pay mode<select value={filters.mode} onChange={e => set({ mode: e.target.value })}><option value="">All</option>{[...new Set([...choices.modes, filters.mode].filter(x => x && x !== "NONE"))].map(m => <option key={m} value={m}>{MODES[m] || m}</option>)}<option value="NONE">{MODES.NONE}</option></select></label>
            <label>Amount from (₹)<input type="number" min="0" step="0.01" inputMode="decimal" value={form.min} onChange={e => setForm(f => ({ ...f, min: e.target.value }))} className="adm-num-input" /></label>
            <label>Amount up to (₹)<input type="number" min="0" step="0.01" inputMode="decimal" value={form.max} onChange={e => setForm(f => ({ ...f, max: e.target.value }))} className="adm-num-input" /></label>
            <button type="submit" className="adm-btn adm-btn-quiet">Apply amounts</button>
            <label>Sort<select value={filters.sort} onChange={e => set({ sort: e.target.value === "newest" ? "" : e.target.value })}>{SORT_NAMES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
            <label>Per page<select value={filters.size} onChange={e => set({ size: e.target.value === "25" ? "" : e.target.value })}>{["25", "50", "100"].map(n => <option key={n} value={n}>{n}</option>)}</select></label>
          </form>
        )}
        {active.length > 0 && (
          <div className="adm-active" aria-label="Active filters">
            {active.map(k => <button key={k} type="button" className="adm-tag" onClick={() => { if (["q", "min", "max"].includes(k)) setForm(f => ({ ...f, [k]: "" })); set({ [k]: "" }); }} aria-label={`Remove ${chipText(k)}`}>{chipText(k)} <span aria-hidden="true">×</span></button>)}
            <button type="button" className="adm-link" onClick={clearAll}>Clear all</button>
          </div>
        )}
      </section>
      {d && filters.test !== "live" && (
        <div className={`adm-banner ${filters.test === "test" ? "warn" : "info"}`} role="status">
          {filters.test === "test" ? <><strong>Showing partner test payments only.</strong> These are real Rs 1-10 SBI payments kept for reconciliation; they never count as a fee payment.</>
            : <><strong>Showing live and test payments together.</strong> The totals below include test payments; test rows are marked TEST.</>}
          {" "}<button type="button" className="adm-link" onClick={() => set({ test: "" })}>Live payments only</button>
        </div>
      )}
      {d && filters.test === "live" && d.hidden > 0 && (
        <p className="adm-test-note">{num(d.hidden)} partner test {d.hidden === 1 ? "payment matches" : "payments match"} these filters and {d.hidden === 1 ? "is" : "are"} not shown or counted. <button type="button" className="adm-link" onClick={() => set({ test: "test" })}>Show test payments</button></p>
      )}
      {payoutRun && (
        <div className={`adm-banner ${payoutRun.error ? "bad" : "info"}`} role="status">
          {payoutRun.busy ? "Asking SBI for the payout status of paid orders not yet paid out… this takes up to half a minute."
            : payoutRun.error ? payoutRun.error
            : <>Asked SBI about <strong>{num(payoutRun.checked)}</strong> paid {payoutRun.checked === 1 ? "order" : "orders"} not yet paid out: <strong>{num(payoutRun.nowPaidOut)}</strong> now paid out ({inr(payoutRun.nowPaidOutAmount)}){payoutRun.failed ? `, ${num(payoutRun.failed)} could not be checked` : ""}{payoutRun.remaining ? `; ${num(payoutRun.remaining)} more to ask, press again in 2 minutes` : ""}.</>}
        </div>
      )}
      {d && (!filters.status || filters.status === "SUCCESS") && d.payout && (
        <PayoutTiles totals={d.payout} link={stage => { const { page, ...rest } = query; return `/admin/payments?${new URLSearchParams({ ...rest, status: "SUCCESS", stage })}`; }} />
      )}
      {d && (
        <div className="adm-summary" role="group" aria-label="Totals for these filters">
          <button type="button" className={`adm-sum${!filters.status ? " on" : ""}`} onClick={() => set({ status: "" })}><span>All matching</span><strong>{num(d.total)}</strong><small>{d.from} to {d.to}</small></button>
          <button type="button" className={`adm-sum good${filters.status === "SUCCESS" ? " on" : ""}`} onClick={() => set({ status: "SUCCESS" })}><span>Paid</span><strong>{inr(sum.SUCCESS?.amount)}</strong><small>{num(count("SUCCESS"))} payments</small></button>
          <button type="button" className={`adm-sum warn${["PENDING", "INITIATED"].includes(filters.status) ? " on" : ""}`} onClick={() => set({ status: "PENDING" })}><span>Open</span><strong>{num(count("PENDING", "INITIATED"))}</strong><small>{num(count("PENDING"))} pending at SBI</small></button>
          <button type="button" className={`adm-sum muted${["FAILED", "CANCELLED"].includes(filters.status) ? " on" : ""}`} onClick={() => set({ status: "FAILED" })}><span>Not completed</span><strong>{num(count("FAILED", "CANCELLED"))}</strong><small>failed or cancelled</small></button>
          {count("REFUNDED") > 0 && <button type="button" className={`adm-sum info${filters.status === "REFUNDED" ? " on" : ""}`} onClick={() => set({ status: "REFUNDED" })}><span>Refunded</span><strong>{inr(sum.REFUNDED?.amount)}</strong><small>{num(count("REFUNDED"))} payments</small></button>}
        </div>
      )}
      {!d ? <Loading state={state} /> : (
        <section className="adm-card">
          <p className="adm-muted adm-small">{state.loading ? "Updating…" : `Showing ${num(d.rows.length ? (d.page - 1) * d.size + 1 : 0)}–${num((d.page - 1) * d.size + d.rows.length)} of ${num(d.total)}.`} Email and mobile are masked.</p>
          {!d.rows.length ? <p className="adm-empty">No payments match these filters.{active.length > 0 && <> <button type="button" className="adm-link" onClick={clearAll}>Clear the filters</button></>}</p> : (
          <div className="adm-table-wrap"><table className="adm-table adm-table-sticky">
            <thead><tr><th>Created (IST)</th><th>Order no.</th><th>Name / roll</th><th>For</th><th>Source</th><th className="num">Amount</th><th>Status</th><th>Mode</th><th>ATRN</th></tr></thead>
            <tbody>{d.rows.map(r => (
              <tr key={r.merchantTxnId} className={r.is_test ? "adm-row-test" : undefined}>
                <td className="adm-nowrap">{when(r.createdAt)}</td>
                <td><Link to={`/admin/payments/${r.merchantTxnId}`} className="adm-mono">{r.merchantTxnId}</Link> <Copy text={r.merchantTxnId} title="Copy order no." /></td>
                <td>{r.student_name}<br /><small className="adm-muted">{r.student_roll}</small></td>
                <td>{label(r.payment_category)}<br /><small className="adm-muted">{r.certificate_name || label(r.payment_type)}</small></td>
                <td>{r.partner_id || "Portal"}{r.partner_ref && <><br /><small className="adm-muted">{r.partner_ref}</small></>}</td>
                <td className="num">{inr(r.amount)}</td>
                <td><Status value={r.status} /><TestBadge on={r.is_test} />{r.clearance ? <><br /><Clearance c={r.clearance} /></> : r.bank_stage && <><br /><small className="adm-muted">{r.bank_stage}</small></>}</td>
                <td>{r.payment_mode ? MODES[r.payment_mode] || r.payment_mode : <span className="adm-muted">—</span>}</td>
                <td className="adm-mono">{r.bankTxnId ? <>{r.bankTxnId} <Copy text={r.bankTxnId} title="Copy ATRN" /></> : "—"}</td>
              </tr>
            ))}</tbody>
          </table></div>)}
          {pages > 1 && (
            <nav className="adm-pager" aria-label="Pages">
              <button type="button" className="adm-btn adm-btn-quiet" disabled={d.page <= 1} onClick={() => set({ page: "" })}>« First</button>
              <button type="button" className="adm-btn adm-btn-quiet" disabled={d.page <= 1} onClick={() => set({ page: String(d.page - 1) })}>← Previous</button>
              <span>Page {d.page} of {pages}</span>
              <button type="button" className="adm-btn adm-btn-quiet" disabled={d.page >= pages} onClick={() => set({ page: String(d.page + 1) })}>Next →</button>
              <button type="button" className="adm-btn adm-btn-quiet" disabled={d.page >= pages} onClick={() => set({ page: String(pages) })}>Last »</button>
            </nav>
          )}
        </section>
      )}
    </>
  );
}

const BY = { STUDENT: "Student (added to the fee)", UNIVERSITY: "University (not collected from the student)" };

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
  const { order: o, bank, clearance, charges, settlement, history } = state.data;
  const rows = [
    ["Order no.", <><span className="adm-mono">{o.merchantTxnId}</span> <Copy text={o.merchantTxnId} title="Copy order no." /></>], ["Status", <><Status value={o.status} /><TestBadge on={o.is_test} /></>],
    [o.is_test ? "Amount (test)" : "Amount (fee)", o.is_test ? <>{inr(o.amount)}{o.test_fee ? <small className="adm-muted"> · stands in for the real fee of {inr(o.test_fee)}</small> : null}</> : inr(o.amount)],
    ["ATRN (SBI reference)", o.bankTxnId ? <><span className="adm-mono">{o.bankTxnId}</span> <Copy text={o.bankTxnId} title="Copy ATRN" /></> : "—"],
    ["Pay mode", o.payment_mode ? MODES[o.payment_mode] || o.payment_mode : "—"], ["Paid at (SBI)", bank?.transactionDate || "—"],
    ["Category", `${label(o.payment_category)} · ${o.certificate_type ? `${o.certificate_name} (${o.certificate_type})` : label(o.payment_type)}`],
    ["Course", o.course || "—"], ["Remarks", o.remarks || "—"], ["Name", o.student_name],
    ["Roll / application no.", o.student_roll ? <>{o.student_roll} <Link className="adm-small" to={`/admin/payments?q=${encodeURIComponent(o.student_roll)}&from=${istDate(-364)}`}>All their payments →</Link></> : "—"],
    ["Email", o.email || "—"], ["Mobile", o.mobile || "—"], ["College", [o.college_code, o.college_name].filter(Boolean).join(" · ") || "—"],
    ["Source", o.partner_id ? `${o.partner_id} · ${o.partner_ref}` : "This portal's form"], ["Created", when(o.createdAt)], ["Last change", when(o.updatedAt)],
  ];
  return (
    <>
      <PageHead title="Payment">
        <button type="button" className="adm-btn adm-btn-quiet" onClick={() => navigate(-1)}>← Back</button>
        {user.role === "admin" && !user.payment_scope && <button type="button" className="adm-btn" onClick={recheck} disabled={check?.busy}>{check?.busy ? "Asking SBI…" : "Re-check with SBI"}</button>}
      </PageHead>
      {o.is_test && (
        <div className="adm-banner warn" role="status"><strong>Partner test payment.</strong> A real SBI payment of {inr(o.amount)} made by {o.partner_id || "a partner"} to test its connection. It is not a fee payment: it does not pay the application and is left out of the fee totals and reports. Keep it for reconciliation with SBI's settlement report.</div>
      )}
      {check && !check.busy && (
        <div className={`adm-banner ${check.error ? "bad" : "info"}`} role="status">
          {check.error || (check.after === check.before
            ? `SBI ${check.bankRecord ? "confirms" : "has no record of this order;"} status ${label(check.after)}.`
            : `Status changed from ${label(check.before)} to ${label(check.after)} per SBI.`)}
        </div>
      )}
      <div className="adm-grid2">
        <section className="adm-card"><h2>Order</h2><dl className="adm-dl">{rows.map(([k, v]) => <React.Fragment key={k}><dt>{k}</dt><dd>{v}</dd></React.Fragment>)}</dl></section>
        <div className="adm-stack">
          {o.status === "SUCCESS" && (
            <section className="adm-card">
              <h2>Settlement {settlement?.category && <span className={`adm-pill ${PAYOUT.find(p => p[0] === settlement.category)?.[2] || "warn"}`}>{PAYOUT_NAME[settlement.category]}</span>}</h2>
              <dl className="adm-dl">
                <dt>Clearance (SBI)</dt><dd>{clearance ? <><Clearance c={clearance} /> <small className="adm-muted">{clearance.note}</small></> : "Not checked yet"}</dd>
                <dt>SBI status</dt><dd>{bank?.bankStatus ? `${bank.bankStatus}${bank.statusDescription ? ` · ${bank.statusDescription}` : ""}` : bank?.statusDescription || "—"}</dd>
                <dt>Last checked with SBI</dt><dd>{bank?.verifiedAt ? when(bank.verifiedAt) : "—"}</dd>
              </dl>
              {!settlement?.paid_out && <p className="adm-muted adm-small">{state.data.recheck?.days
                ? `The portal asks SBI again every ${state.data.recheck.hours === 1 ? "hour" : `${state.data.recheck.hours} hours`} until SBI pays it out (for ${state.data.recheck.days} days); press Re-check with SBI for the stage right now.`
                : "The portal no longer follows paid orders to settlement; press Re-check with SBI for the stage right now."}</p>}
            </section>
          )}
          {charges && (
            <section className="adm-card">
              <h2>Charges (SBI ePay)</h2>
              <dl className="adm-dl">
                <dt>Fee</dt><dd>{inr(o.amount)}</dd>
                <dt>Transaction charge</dt><dd>{inr(charges.transaction_charge)}</dd>
                <dt>GST on charge</dt><dd>{inr(charges.gst_on_charge)}</dd>
                <dt>Paid by</dt><dd>{charges.charges_paid_by ? BY[charges.charges_paid_by] : "No charge"}</dd>
                <dt>Total paid by the student</dt><dd><strong>{inr(charges.total_paid)}</strong></dd>
              </dl>
            </section>
          )}
          <section className="adm-card">
            <h2>As reported by SBI</h2>
            {bank ? <dl className="adm-dl">{Object.entries(bank).filter(([k]) => k !== "source").map(([k, v]) => <React.Fragment key={k}><dt>{label(k)}</dt><dd>{String(v ?? "—")}</dd></React.Fragment>)}</dl>
              : <p className="adm-muted">No SBI verification stored yet.</p>}
          </section>
          {history && (
            <section className="adm-card">
              <h2>Admin activity on this payment</h2>
              {!history.length ? <p className="adm-muted">None yet.</p> : (
                <ul className="adm-timeline">{history.map((h, i) => <li key={i}><span className="adm-muted adm-small">{when(h.createdAt)}</span> <strong>{h.username}</strong> {h.action === "payment.verify" ? `re-checked with SBI: ${h.detail.split(" ").slice(1).join(" ")}` : "viewed it"}</li>)}</ul>
              )}
            </section>
          )}
        </div>
      </div>
    </>
  );
}

/* ---------------------------- reports ---------------------------- */

/** Every IST day from `from` to `to` (YYYY-MM-DD), with 0 where nothing was collected. */
function everyDay(from, to, rows) {
  const have = new Map(rows.map(r => [String(r.day).slice(0, 10), r]));
  const out = [];
  for (let t = Date.parse(`${from}T00:00:00Z`), end = Date.parse(`${to}T00:00:00Z`); t <= end && out.length < 400; t += 86400000) {
    const k = new Date(t).toISOString().slice(0, 10);
    out.push({ day: k, amount: Number(have.get(k)?.amount || 0) });
  }
  return out;
}

export function Reports({ user }) {
  const navigate = useNavigate();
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
        {user.role === "admin" && d?.tests?.length > 0 && <a className="adm-btn adm-btn-quiet" href={adminApi.csvUrl({ ...range, test: "test" })}>Test payments (CSV)</a>}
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
            <Tile label="Not completed" value={num(["FAILED", "CANCELLED"].reduce((a, s) => a + (totals[s]?.orders || 0), 0))} note="failed or cancelled" />
            <Tile label="Still open" value={num((totals.INITIATED?.orders || 0) + (totals.PENDING?.orders || 0))} note="started or pending at SBI" />
            <Tile label="Refunded" value={inr(totals.REFUNDED?.amount)} note={`${num(totals.REFUNDED?.orders)} orders`} />
          </div>
          <section className="adm-card">
            <BarChart title={`Amount collected per day (${shortDay(d.from)} to ${shortDay(d.to)})`} series={[{ name: "Collected" }]} format={inr}
              rows={everyDay(d.from, d.to, d.byDay).map(r => ({ key: r.day, label: shortDay(r.day), long: bucketText("day", r.day), values: [r.amount] }))}
              onSelect={r => r && navigate(`/admin/payments?${new URLSearchParams({ from: r.key, to: r.key, status: "SUCCESS" })}`)}
              hint="Click a day to open its paid payments." />
          </section>
          <div className="adm-grid2">
            <ReportTable title="By fee category" rows={d.byCategory} first="category" />
            <ReportTable title="By source" rows={d.byPartner} first="partner" />
            <ReportTable title="Paid, by pay mode" rows={d.byMode} first="mode" />
            <section className="adm-card"><h2>Paid, by payout (SBI)</h2><table className="adm-table"><thead><tr><th>Category</th><th className="num">Orders</th><th className="num">Amount</th></tr></thead>
              <tbody>{PAYOUT.map(([key, name, tone]) => <tr key={key}><td><span className={`adm-pill ${tone}`}>{name}</span></td><td className="num">{num(d.byPayout?.[key]?.count || 0)}</td><td className="num">{inr(d.byPayout?.[key]?.amount || 0)}</td></tr>)}</tbody></table>
              <p className="adm-muted adm-small">Paid out is SBI's word; Finance confirms each payout against the University's bank statement.</p></section>
            <section className="adm-card"><h2>Paid, by clearance (SBI)</h2><table className="adm-table"><thead><tr><th>Stage</th><th className="num">Orders</th><th className="num">Amount</th></tr></thead>
              <tbody>{(d.byStage || []).map(r => <tr key={r.stage || "none"}><td>{r.clearance ? <Clearance c={r.clearance} /> : <span className="adm-muted">Not checked yet</span>}</td><td className="num">{num(r.orders)}</td><td className="num">{inr(r.amount)}</td></tr>)}</tbody></table></section>
            {d.tests?.length > 0 && (
              <section className="adm-card adm-card-test"><h2>Partner test payments <span className="adm-pill test">TEST</span></h2>
                <p className="adm-muted adm-small">Real Rs 1-10 SBI payments, left out of every total on this page. They appear in SBI's settlement report; match them here.</p>
                <table className="adm-table"><thead><tr><th>Partner</th><th className="num">Orders</th><th className="num">Paid</th><th className="num">Amount paid</th></tr></thead>
                  <tbody>{d.tests.map(r => <tr key={r.partner}><td>{r.partner}</td><td className="num">{num(r.orders)}</td><td className="num">{num(r.paid)}</td><td className="num">{inr(r.amount)}</td></tr>)}</tbody></table>
                <p><Link to={`/admin/payments?test=test&from=${d.from}&to=${d.to}`}>See the test payments →</Link></p>
              </section>
            )}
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


const shortDay = k => new Date(`${k}T00:00:00+05:30`).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" });
const shortHour = k => new Date(k).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false });

export function Traffic() {
  const [hours, setHours] = useState(24);
  const [sel, setSel] = useState(null);
  const span = hours <= 24 ? "hour" : "day";
  const state = useAdminData(() => adminApi.metrics(hours), [hours], { refreshMs: 60000 });
  const d = state.data;
  const total = d ? d.routes.reduce((a, r) => a + r.hits, 0) : 0;
  const misses = d ? d.routes.reduce((a, r) => a + r.client_errors + r.server_errors, 0) : 0;
  return (
    <>
      <PageHead title="API traffic">
        <div className="adm-chips">{[[24, "24 hours"], [168, "7 days"], [720, "30 days"]].map(([h, t]) => <button key={h} type="button" className={`adm-chip${hours === h ? " on" : ""}`} aria-pressed={hours === h} onClick={() => { setHours(h); setSel(null); }}>{t}</button>)}</div>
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
            <BarChart title={span === "hour" ? "Requests per hour (IST)" : "Requests per day (IST)"} series={[{ name: "Hits" }, { name: "Misses" }]}
              rows={d.series.map(s => ({ key: String(s.bucket), label: span === "hour" ? shortHour(s.bucket) : shortDay(s.bucket), long: bucketText(span, String(s.bucket)), values: [s.hits - s.misses, s.misses] }))}
              selected={sel} onSelect={r => setSel(r ? r.key : null)}
              hint="Click a bar (or Tab to it and press Enter) to see every request in that period: why each miss was refused and which address was asked for." />
          </section>
          {sel && <BucketDetail key={sel} span={span} at={sel} onClose={() => setSel(null)} />}
          <section className="adm-card"><h2>By endpoint</h2>
            <div className="adm-table-wrap"><table className="adm-table"><thead><tr><th>Endpoint</th><th className="num">Requests</th><th className="num">Hits</th><th className="num">4xx</th><th className="num">5xx</th><th className="num">Avg ms</th><th className="num">Max ms</th></tr></thead>
              <tbody>{d.routes.map(r => <tr key={r.route}><td>{routeName(r.route)}<br /><small className="adm-muted adm-mono">{r.route}</small></td><td className="num">{num(r.hits)}</td><td className="num">{num(r.ok)}</td><td className="num">{num(r.client_errors)}</td><td className={`num${r.server_errors ? " adm-bad" : ""}`}>{num(r.server_errors)}</td><td className="num">{num(r.avg_ms)}</td><td className="num">{num(r.max_ms)}</td></tr>)}</tbody></table></div>
          </section>
          <section className="adm-card"><h2>Misses by reason</h2>
            {!d.codes.length ? <p className="adm-muted">No misses in this period.</p> : (
              <div className="adm-table-wrap"><table className="adm-table"><thead><tr><th>Endpoint</th><th>Status</th><th>Reason</th><th className="num">Count</th></tr></thead>
                <tbody>{d.codes.map(c => <tr key={`${c.route}${c.status}${c.code}`}><td>{routeName(c.route)}</td><td><span className={`adm-pill ${c.status >= 500 ? "bad" : "warn"}`}>{c.status}</span></td><td>{reason(c)}{c.code && <><br /><small className="adm-mono adm-muted">{c.code}</small></>}</td><td className="num">{num(c.hits)}</td></tr>)}</tbody></table></div>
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
                    <dt>Allowed servers</dt><dd>{p.network?.allowed?.length
                      ? <>{p.network.allowed.map(a => <span key={a} className="adm-mono adm-inline">{a}</span>)} <span className={`adm-pill ${p.network.mode === "enforce" ? "good" : "warn"}`}>{p.network.mode === "enforce" ? "Enforced" : "Logging only"}</span></>
                      : <span className="adm-muted">Not restricted (no PARTNER_{p.id}_ALLOWED_IPS)</span>}
                      {p.network?.invalid?.length > 0 && <span className="adm-bad"> · ignored, not an address: {p.network.invalid.join(", ")}</span>}</dd>
                    {p.network?.recent?.length > 0 && <><dt>Calls came from (since restart)</dt><dd>{p.network.recent.map(s => (
                      <span key={s.address} className="adm-inline" title={`Last ${when(s.last)}`}><span className="adm-mono">{s.address}</span> {num(s.calls)}× {s.allowed === false
                        ? <span className="adm-pill bad">{s.refused ? `refused ${num(s.refused)}` : "not on the list"}</span>
                        : s.allowed ? <span className="adm-pill good">allowed</span> : null}</span>
                    ))}</dd></>}
                    <dt>Last order / paid</dt><dd>{when(p.lastOrder)} / {when(p.lastPaid)}</dd>
                    <dt>Last 7 days</dt><dd>{num(p.week.requests)} requests · {num(p.week.ok)} accepted · <span className={p.week.authFailures ? "adm-bad" : ""}>{num(p.week.authFailures)} key/signature failures</span></dd>
                    <dt>Orders (7 days)</dt><dd>{Object.keys(o).length ? Object.entries(o).map(([s, n]) => <span key={s} className="adm-inline"><Status value={s} /> {num(n)}</span>) : "None"}{p.week.paidAmount ? ` · ${inr(p.week.paidAmount)} paid` : ""}</dd>
                    {p.week.tests && Object.keys(p.week.tests.orders).length > 0 && <><dt>Test payments (7 days) <span className="adm-pill test">TEST</span></dt><dd>{Object.entries(p.week.tests.orders).map(([s, n]) => <span key={s} className="adm-inline"><Status value={s} /> {num(n)}</span>)}{p.week.tests.paidAmount ? ` · ${inr(p.week.tests.paidAmount)} paid` : ""} <Link className="adm-small" to={`/admin/payments?test=test&partner=${p.id}`}>See them →</Link></dd></>}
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
