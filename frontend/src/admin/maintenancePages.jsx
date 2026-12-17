import React, { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { adminApi, errorText } from "./adminApi";
import { useAdminData, when, num } from "./useAdminData";
import { Loading, PageHead } from "./pages";

const AUDIENCES = [["PARTNER", "Partner portal teams"], ["STAFF", "University staff"], ["STUDENTS", "Students with open payments"]];
const REMINDERS = [[10080, "1 week"], [1440, "1 day"], [180, "3 hours"], [60, "1 hour"], [15, "15 minutes"]];
const NOTICE = { announce: "Announcement", start: "Started", end: "Completed", cancel: "Cancelled", test: "Test" };
export const noticeName = n => NOTICE[n] || (n.startsWith("update-") ? `Update ${n.slice(7)}` : n.startsWith("remind-") ? `Reminder (${REMINDERS.find(([m]) => `remind-${m}` === n)?.[1] || n.slice(7) + " min"} before)` : n);
// <input type="datetime-local"> values are entered and shown in India time.
const toIst = v => (v ? new Date(`${v}:00+05:30`).toISOString() : null);
const istInput = offsetMinutes => new Date(Date.now() + 5.5 * 3600000 + offsetMinutes * 60000).toISOString().slice(0, 16);

// Ready-made messages; admins can change them before saving.
const TEMPLATES = [
  ["Server upgrade", "Online fee payments are paused while we upgrade the payment server. Please try again after the time shown. Payments already made are safe."],
  ["SBI downtime", "SBI ePay is under maintenance, so online fee payments are paused. Please try again after the time shown. Payments already made are safe."],
  ["Urgent fix", "Online fee payments are paused for a short time while we fix a problem. Please try again in a little while. Do not pay twice."],
  ["Fee deadline", "The last date for paying this fee online is approaching. Please complete your payment in time; payments are recorded the moment SBI confirms them."],
];
const fromIso = iso => (iso ? new Date(new Date(iso).getTime() + 5.5 * 3600000).toISOString().slice(0, 16) : "");

function Templates({ onPick, only }) {
  return (
    <div className="adm-chips adm-templates" role="group" aria-label="Message templates">
      <span className="adm-muted adm-small">Templates:</span>
      {TEMPLATES.filter(([name]) => !only || only.includes(name)).map(([name, text]) => <button key={name} type="button" className="adm-chip" onClick={() => onPick(text, name)}>{name}</button>)}
    </div>
  );
}

/** How the notice looks on the public portal. */
function Preview({ tone = "warning", title, message, extra }) {
  if (!message) return null;
  return (
    <div className="adm-preview">
      <span className="adm-muted adm-small">Preview on the portal</span>
      <div className={`adm-preview-banner ${tone}`}>{title && <strong>{title}: </strong>}{message}{extra ? ` ${extra}` : ""}</div>
    </div>
  );
}

/* ---------------------------- maintenance ---------------------------- */

export function Maintenance({ user }) {
  const state = useAdminData(() => adminApi.maintenance(), [], { refreshMs: 30000 });
  const canChange = user.role === "admin";
  const d = state.data;
  const [tab, setTab] = useState("now");
  const open = d ? d.windows.filter(w => ["SCHEDULED", "ACTIVE"].includes(w.status)) : [];
  const past = d ? d.windows.filter(w => !["SCHEDULED", "ACTIVE"].includes(w.status)) : [];
  return (
    <>
      <PageHead title="Maintenance & notices"><button type="button" className="adm-btn adm-btn-quiet" onClick={state.reload}>Refresh</button></PageHead>
      <p className="adm-intro">Pause payments now or on a schedule, tell partners, staff and students by mail, and put a notice on the public portal.</p>
      {!d ? <Loading state={state} /> : (
        <>
          <div className="adm-status-row">
            <StatusCard name="Payments" good={!d.current.active && d.paymentsEnabled} text={d.current.active ? "Paused (maintenance)" : d.paymentsEnabled ? "Open" : "Closed in backend/.env"} />
            <StatusCard name="Portal announcement" good={Boolean(d.announcementLive)} neutral text={d.announcementLive ? "Showing" : d.announcement?.on ? "Scheduled or expired" : "Off"} />
            <StatusCard name="Scheduled windows" neutral good={open.length > 0} text={open.length ? `${open.length} upcoming or running` : "None"} />
            <StatusCard name="Mail" good={d.mail.enabled} text={d.mail.enabled ? `On · ${num((d.contacts?.PARTNER || 0) + (d.contacts?.STAFF || 0))} contacts` : "Not set up"} />
          </div>
          <div className="adm-tabs" role="tablist">
            {[["now", "Pause now"], ["schedule", "Schedule"], ["announce", "Portal announcement"]].map(([k, t]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} className={`adm-tab${tab === k ? " on" : ""}`} onClick={() => setTab(k)}>{t}</button>
            ))}
          </div>
          {tab === "now" && <Toggle current={d.current} paymentsEnabled={d.paymentsEnabled} canChange={canChange} onChanged={state.reload} />}
          {tab === "schedule" && (canChange ? <ScheduleForm mailEnabled={d.mail.enabled} onCreated={() => { state.reload(); }} /> : <p className="adm-muted">Only admins can schedule maintenance.</p>)}
          {tab === "announce" && <Announcement stored={d.announcement} live={d.announcementLive} canChange={canChange} onChanged={state.reload} />}
          <section className="adm-card">
            <h2>Upcoming and running</h2>
            {!open.length ? <p className="adm-muted">Nothing scheduled.</p> : <Windows list={open} canChange={canChange} onChanged={state.reload} />}
          </section>
          {past.length > 0 && (
            <details className="adm-card adm-details">
              <summary><h2>Past and cancelled ({past.length})</h2></summary>
              <Windows list={past} canChange={false} onChanged={state.reload} />
            </details>
          )}
          <section className="adm-card adm-note">
            <h2>What maintenance does</h2>
            <ul>
              <li><strong>Closed:</strong> starting new payments on this portal's forms and from partner portals, and opening the payment page. Students see the maintenance message; partner portals get <code>503 MAINTENANCE</code>.</li>
              <li><strong>Still open:</strong> returns and callbacks from SBI, receipts, status checks and cancel, so a payment already at the bank always completes and is recorded.</li>
              <li><strong>Portal notice:</strong> the public site shows a banner from 7 days before a scheduled window, and a notice while maintenance is on. A portal announcement shows a banner without pausing anything.</li>
              <li><strong>Mails:</strong> an announcement when you schedule, reminders before, a notice at the start and end, and an update if you change a window and choose to tell people. Students are mailed only if their payment is pending or was started in the last 6 hours (at most 500 per notice).</li>
            </ul>
          </section>
        </>
      )}
    </>
  );
}

const StatusCard = ({ name, good, neutral, text }) => (
  <div className={`adm-status ${good ? "good" : neutral ? "muted" : "bad"}`}><span>{name}</span><strong>{text}</strong></div>
);

function Windows({ list, canChange, onChanged }) {
  const [editing, setEditing] = useState(null);
  return (
    <div className="adm-table-wrap"><table className="adm-table">
      <thead><tr><th>Window (IST)</th><th>Title and message</th><th>Status</th><th>Mails</th><th /></tr></thead>
      <tbody>{list.map(w => (
        <React.Fragment key={w.id}>
          <tr>
            <td className="adm-nowrap">{when(w.starts_at)}<br /><small className="adm-muted">to {when(w.ends_at)}</small></td>
            <td><strong>{w.title}</strong><br /><small className="adm-muted adm-clamp">{w.message}</small><br /><small className="adm-muted">{w.audiences.split(",").map(a => AUDIENCES.find(x => x[0] === a)?.[1] || a).join(", ")} · by {w.created_by || "—"}</small></td>
            <td><span className={`adm-pill ${{ ACTIVE: "bad", SCHEDULED: "warn", COMPLETED: "good", CANCELLED: "muted" }[w.status]}`}>{w.status.toLowerCase()}</span></td>
            <td>{w.mails.length ? w.mails.map(m => <div key={m.notice + m.status}><small>{noticeName(m.notice)}: {num(m.count)} {m.status.toLowerCase()}</small></div>) : <small className="adm-muted">none yet</small>}
              <div><Link className="adm-small" to={`/admin/contacts?window=${w.id}`}>Mail log →</Link></div></td>
            <td className="adm-row-actions">{canChange && <>
              <button type="button" className="adm-btn adm-btn-quiet" onClick={() => setEditing(editing === w.id ? null : w.id)} aria-expanded={editing === w.id}>{editing === w.id ? "Close" : "Edit"}</button>
              <CancelWindow w={w} onDone={onChanged} />
            </>}</td>
          </tr>
          {editing === w.id && <tr className="adm-edit-panel"><td colSpan={5}><EditWindow w={w} onDone={() => { setEditing(null); onChanged(); }} /></td></tr>}
        </React.Fragment>
      ))}</tbody>
    </table></div>
  );
}

function EditWindow({ w, onDone }) {
  const running = w.status === "ACTIVE";
  const told = w.notices_sent.includes("announce") || w.notices_sent.includes("start");
  const [f, setF] = useState({ title: w.title, message: w.message, starts: fromIso(w.starts_at), ends: fromIso(w.ends_at), audiences: w.audiences.split(","), reminders: String(w.reminders || "").split(",").map(Number).filter(Boolean), notify: told });
  const [state, setState] = useState({});
  const toggle = (key, value) => setF(x => ({ ...x, [key]: x[key].includes(value) ? x[key].filter(v => v !== value) : [...x[key], value] }));
  async function save(e) {
    e.preventDefault();
    setState({ busy: true });
    const body = { title: f.title, message: f.message, ends_at: toIst(f.ends), notify: f.notify && told,
      ...(running ? {} : { starts_at: toIst(f.starts), audiences: f.audiences, reminders: f.reminders }) };
    try { const r = await adminApi.updateWindow(w.id, body); setState({ done: r.mailed ? `Saved. Update mailed: ${r.mailed.SENT} sent, ${r.mailed.FAILED} failed, ${r.mailed.SKIPPED} skipped.` : "Saved." }); setTimeout(onDone, 900); }
    catch (err) { setState({ error: errorText(err) }); }
  }
  return (
    <form className="adm-form adm-form-inline" onSubmit={save}>
      {running && <p className="adm-banner warn">This window is running: you can change its title, message and end time. To stop it now, use End now.</p>}
      <div className="adm-form-row">
        <label>Starts (IST)<input type="datetime-local" value={f.starts} disabled={running} onChange={e => setF({ ...f, starts: e.target.value })} required /></label>
        <label>Ends (IST)<input type="datetime-local" value={f.ends} min={f.starts} onChange={e => setF({ ...f, ends: e.target.value })} required /></label>
      </div>
      <label>Title<input value={f.title} maxLength={150} onChange={e => setF({ ...f, title: e.target.value })} required /></label>
      <label>Message<textarea rows={3} maxLength={2000} value={f.message} onChange={e => setF({ ...f, message: e.target.value })} required /></label>
      <Preview title={f.title} message={f.message} tone="warning" />
      {!running && <>
        <fieldset><legend>Send mails to</legend>{AUDIENCES.map(([v, t]) => <label key={v} className="adm-check"><input type="checkbox" checked={f.audiences.includes(v)} onChange={() => toggle("audiences", v)} />{t}</label>)}</fieldset>
        <fieldset><legend>Reminders before the start</legend>{REMINDERS.map(([v, t]) => <label key={v} className="adm-check"><input type="checkbox" checked={f.reminders.includes(v)} onChange={() => toggle("reminders", v)} />{t}</label>)}</fieldset>
      </>}
      {told
        ? <label className="adm-check"><input type="checkbox" checked={f.notify} onChange={e => setF({ ...f, notify: e.target.checked })} />Mail an update to everyone already told about this window</label>
        : <p className="adm-muted adm-small">Nobody has been mailed about it yet; the announcement uses the new details.</p>}
      <div className="adm-row-actions">
        <button type="submit" className="adm-btn" disabled={state.busy}>{state.busy ? "Saving…" : "Save changes"}</button>
        {state.error && <span className="adm-error" role="alert">{state.error}</span>}
        {state.done && <span className="adm-ok" role="status">{state.done}</span>}
      </div>
    </form>
  );
}

function Toggle({ current, paymentsEnabled, canChange, onChanged }) {
  const manualOn = current.active && current.source === "manual";
  const [message, setMessage] = useState(manualOn ? current.message : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(null);
  async function change(on, edit = false) {
    if (on && !edit && !window.confirm("Pause all new payments now? Students and partner portals will see the maintenance message.")) return;
    if (!on && !window.confirm("Switch maintenance off and open payments again?")) return;
    setBusy(true); setError(null); setSaved(null);
    try { await adminApi.setMaintenance({ on, message: message.trim() || undefined }); if (!on) setMessage(""); setSaved(edit ? "Message updated." : on ? "Maintenance is on." : "Payments are open again."); onChanged(); }
    catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }
  return (
    <section className={`adm-card adm-toggle ${current.active ? "on" : "off"}`}>
      <div>
        <h2>Maintenance mode: {current.active ? "ON" : "off"}</h2>
        {current.active
          ? <p><strong>New payments are paused.</strong> {current.message}<br /><small className="adm-muted">{current.source === "manual" ? `Switched on ${when(current.since)} by ${current.by || "an admin"}.` : `Scheduled window until ${when(current.until)}.`}</small></p>
          : <p>Payments are open{paymentsEnabled ? "." : ", but PAYMENTS_ENABLED is off in backend/.env, so they are closed anyway."}</p>}
        {current.active && current.source === "scheduled" && <p className="adm-muted">To change or end a scheduled window, use Edit or End now in the list below.</p>}
      </div>
      {canChange && current.source !== "scheduled" && (
        <div className="adm-toggle-actions">
          <Templates only={["Server upgrade", "SBI downtime", "Urgent fix"]} onPick={t => setMessage(t)} />
          <label>{manualOn ? "Message shown to students" : "Message for students (optional)"}<textarea rows={3} maxLength={500} value={message} onChange={e => setMessage(e.target.value)} placeholder="Online payments are paused for scheduled maintenance. Please try again later." /></label>
          <Preview title="Maintenance" message={message.trim() || (manualOn ? current.message : "Online payments are paused for scheduled maintenance. Please try again later.")} extra="Payments already made are safe; do not pay twice." />
          <div className="adm-row-actions">
            {manualOn && <button type="button" className="adm-btn adm-btn-quiet" disabled={busy || !message.trim() || message.trim() === current.message} onClick={() => change(true, true)}>Update message</button>}
            <button type="button" className={`adm-btn${manualOn ? "" : " adm-btn-danger"}`} disabled={busy} onClick={() => change(!manualOn)}>
              {busy ? "Saving…" : manualOn ? "Switch off (open payments)" : "Switch maintenance on now"}
            </button>
          </div>
          {error && <p className="adm-error" role="alert">{error}</p>}
          {saved && <p className="adm-ok" role="status">{saved}</p>}
        </div>
      )}
    </section>
  );
}

function Announcement({ stored, live, canChange, onChanged }) {
  const on = Boolean(stored?.on);
  const [f, setF] = useState({ title: stored?.title || "", message: stored?.message || "", tone: stored?.tone || "info", starts: fromIso(stored?.starts_at), until: fromIso(stored?.until) });
  const [state, setState] = useState({});
  async function save(turnOn) {
    setState({ busy: true });
    try {
      await adminApi.setAnnouncement(turnOn ? { on: true, title: f.title.trim() || null, message: f.message.trim(), tone: f.tone, starts_at: toIst(f.starts), until: toIst(f.until) } : { on: false });
      setState({ done: turnOn ? "Saved. The portal shows it within 2 minutes." : "Announcement removed." }); onChanged();
    } catch (err) { setState({ error: errorText(err) }); }
  }
  return (
    <section className="adm-card adm-form">
      <h2>Portal announcement {live ? <span className="adm-pill good">Showing now</span> : on ? <span className="adm-pill warn">Saved, not showing now</span> : <span className="adm-pill muted">Off</span>}</h2>
      <p className="adm-muted adm-small">A banner at the top of the public portal, for news such as fee deadlines or bank delays. Payments stay open.{on && stored?.by ? ` Last set by ${stored.by}, ${when(stored.at)}.` : ""}</p>
      {canChange ? <>
        <Templates only={["Fee deadline", "SBI downtime"]} onPick={(t, name) => setF(x => ({ ...x, message: t, title: x.title || (name === "Fee deadline" ? "Last date" : "Notice") }))} />
        <div className="adm-form-row">
          <label>Heading (optional)<input value={f.title} maxLength={80} onChange={e => setF({ ...f, title: e.target.value })} placeholder="Last date" /></label>
          <label>Style<select value={f.tone} onChange={e => setF({ ...f, tone: e.target.value })}><option value="info">Information (blue)</option><option value="warning">Important (amber)</option></select></label>
        </div>
        <label>Message<textarea rows={3} maxLength={500} value={f.message} onChange={e => setF({ ...f, message: e.target.value })} placeholder="Special supplementary examination fee: the last date to pay online is 31 December 2026." /></label>
        <div className="adm-form-row">
          <label>Show from (IST, optional)<input type="datetime-local" value={f.starts} onChange={e => setF({ ...f, starts: e.target.value })} /></label>
          <label>Show until (IST, optional)<input type="datetime-local" value={f.until} min={f.starts} onChange={e => setF({ ...f, until: e.target.value })} /></label>
        </div>
        <Preview tone={f.tone} title={f.title.trim()} message={f.message.trim()} />
        <div className="adm-row-actions">
          <button type="button" className="adm-btn" disabled={state.busy || f.message.trim().length < 10} onClick={() => save(true)}>{on ? "Save announcement" : "Show announcement"}</button>
          {on && <button type="button" className="adm-btn adm-btn-quiet" disabled={state.busy} onClick={() => save(false)}>Remove</button>}
          {state.error && <span className="adm-error" role="alert">{state.error}</span>}
          {state.done && <span className="adm-ok" role="status">{state.done}</span>}
        </div>
      </> : on ? <Preview tone={stored.tone} title={stored.title} message={stored.message} /> : <p className="adm-muted">No announcement.</p>}
    </section>
  );
}

function ScheduleForm({ mailEnabled, onCreated }) {
  const blank = { title: "", message: "", starts: istInput(24 * 60), ends: istInput(24 * 60 + 120), audiences: ["PARTNER", "STAFF", "STUDENTS"], reminders: [1440, 60] };
  const [f, setF] = useState(blank);
  const [state, setState] = useState({});
  const toggle = (key, value) => setF(x => ({ ...x, [key]: x[key].includes(value) ? x[key].filter(v => v !== value) : [...x[key], value] }));
  const hours = f.starts && f.ends ? (new Date(`${f.ends}:00+05:30`) - new Date(`${f.starts}:00+05:30`)) / 3600000 : 0;
  async function submit(e) {
    e.preventDefault();
    setState({ busy: true });
    try {
      await adminApi.createWindow({ title: f.title, message: f.message, starts_at: toIst(f.starts), ends_at: toIst(f.ends), audiences: f.audiences, reminders: f.reminders });
      setF(blank); setState({ done: true }); onCreated();
    } catch (err) { setState({ error: errorText(err) }); }
  }
  return (
    <form className="adm-card adm-form" onSubmit={submit}>
      <h2>Schedule maintenance</h2>
      {!mailEnabled && <p className="adm-banner warn">Email is not set up yet: the window, banner and pause still work, but mails are only recorded as skipped. See Contacts &amp; mail.</p>}
      <div className="adm-form-row">
        <label>Starts (IST)<input type="datetime-local" value={f.starts} onChange={e => setF({ ...f, starts: e.target.value })} required /></label>
        <label>Ends (IST)<input type="datetime-local" value={f.ends} min={f.starts} onChange={e => setF({ ...f, ends: e.target.value })} required /></label>
      </div>
      {hours > 0 && <p className="adm-muted adm-small">Payments will be paused for {hours >= 1 ? `${Math.round(hours * 10) / 10} hours` : `${Math.round(hours * 60)} minutes`}.{hours > 72 ? " A window may last at most 3 days." : ""}</p>}
      <Templates only={["Server upgrade", "SBI downtime"]} onPick={(t, name) => setF(x => ({ ...x, message: t, title: x.title || name }))} />
      <label>Title<input value={f.title} maxLength={150} onChange={e => setF({ ...f, title: e.target.value })} placeholder="Server upgrade" required /></label>
      <label>Message (shown on the portal and in the mails)<textarea rows={3} maxLength={2000} value={f.message} onChange={e => setF({ ...f, message: e.target.value })} placeholder="Online fee payments will be unavailable during this time. Please complete pending payments before it starts." required /></label>
      <Preview tone="info" title="Scheduled maintenance" message={f.message ? `online payments will be unavailable from ${f.starts ? when(toIst(f.starts)) : "…"} to ${f.ends ? when(toIst(f.ends)) : "…"}. ${f.message}` : ""} />
      <fieldset><legend>Send mails to</legend>{AUDIENCES.map(([v, t]) => <label key={v} className="adm-check"><input type="checkbox" checked={f.audiences.includes(v)} onChange={() => toggle("audiences", v)} />{t}</label>)}</fieldset>
      <fieldset><legend>Reminders before the start</legend>{REMINDERS.map(([v, t]) => <label key={v} className="adm-check"><input type="checkbox" checked={f.reminders.includes(v)} onChange={() => toggle("reminders", v)} />{t}</label>)}</fieldset>
      <p className="adm-muted adm-small">The announcement goes out as soon as you schedule. Notices also go out when it starts and ends. Payments pause automatically for the whole window. You can edit it later.</p>
      <button type="submit" className="adm-btn" disabled={state.busy}>{state.busy ? "Scheduling…" : "Schedule and announce"}</button>
      {state.error && <p className="adm-error" role="alert">{state.error}</p>}
      {state.done && <p className="adm-ok" role="status">Scheduled. The announcement is being sent.</p>}
    </form>
  );
}

function CancelWindow({ w, onDone }) {
  const [busy, setBusy] = useState(false);
  if (!["SCHEDULED", "ACTIVE"].includes(w.status)) return null;
  const cancel = async () => {
    if (!window.confirm(`${w.status === "ACTIVE" ? "End" : "Cancel"} "${w.title}"? Everyone already told about it gets a ${w.status === "ACTIVE" ? "completion" : "cancellation"} mail${w.status === "ACTIVE" ? ", and payments reopen now" : ""}.`)) return;
    setBusy(true);
    try { await adminApi.cancelWindow(w.id); onDone(); } catch (err) { window.alert(errorText(err)); setBusy(false); }
  };
  return <button type="button" className={`adm-btn ${w.status === "ACTIVE" ? "adm-btn-danger" : "adm-btn-quiet"}`} disabled={busy} onClick={cancel}>{w.status === "ACTIVE" ? "End now" : "Cancel"}</button>;
}

/* ---------------------------- contacts & mail ---------------------------- */

export function Contacts({ user }) {
  const contacts = useAdminData(() => adminApi.contacts(), []);
  const mail = useAdminData(() => adminApi.mail(), []);
  const canChange = user.role === "admin";
  return (
    <>
      <PageHead title="Contacts & mail" />
      <MailSetup mail={mail} canChange={canChange} />
      <section className="adm-card">
        <h2>Who receives maintenance mails</h2>
        <p className="adm-muted">Partner portal teams and University staff. Students with open payments are added automatically for each notice.</p>
        {!contacts.data ? <Loading state={contacts} /> : (
          <div className="adm-table-wrap"><table className="adm-table">
            <thead><tr><th>Name</th><th>Email</th><th>Group</th><th>Active</th>{canChange && <th />}</tr></thead>
            <tbody>
              {contacts.data.contacts.map(c => <ContactRow key={c.id} c={c} canChange={canChange} onChanged={contacts.reload} />)}
              {canChange && <ContactRow c={null} canChange onChanged={contacts.reload} />}
            </tbody>
          </table></div>
        )}
      </section>
      <MailLog />
    </>
  );
}

function MailSetup({ mail, canChange }) {
  const [to, setTo] = useState("");
  const [result, setResult] = useState(null);
  const smtp = mail.data?.smtp;
  const test = async e => {
    e.preventDefault();
    setResult({ busy: true });
    try { await adminApi.testMail(to); setResult({ ok: `Test mail sent to ${to}.` }); mail.reload(); }
    catch (err) { setResult({ error: errorText(err) }); mail.reload(); }
  };
  return (
    <section className="adm-card">
      <h2>Email (SMTP)</h2>
      {!smtp ? <Loading state={mail} /> : !smtp.enabled ? (
        <div className="adm-note">
          <p><span className="adm-pill warn">Not set up</span> Mails are recorded as skipped until the server has SMTP settings.</p>
          <p className="adm-small">Software Development Cell: portal mail goes out from the support mailbox support.epay@jntugv.edu.in. Turn on 2-step verification for it in Google Workspace, create an app password, then add to backend/.env and restart the backend:</p>
          <pre className="adm-pre">{`SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_USER=support.epay@jntugv.edu.in
SMTP_PASS=<16-character app password>
MAIL_FROM="JntugvEpay <support.epay@jntugv.edu.in>"`}</pre>
        </div>
      ) : (
        <p>{smtp.ok ? <span className="adm-pill good">Connected</span> : <span className="adm-pill bad">Cannot connect</span>} {smtp.host}{smtp.error ? ` (${smtp.error})` : ""}</p>
      )}
      {canChange && smtp?.enabled && (
        <form className="adm-inline-form" onSubmit={test}>
          <label>Send a test mail to<input type="email" value={to} onChange={e => setTo(e.target.value)} required /></label>
          <button type="submit" className="adm-btn" disabled={result?.busy}>Send test</button>
          {result?.ok && <span className="adm-ok">{result.ok}</span>}
          {result?.error && <span className="adm-error">{result.error}</span>}
        </form>
      )}
    </section>
  );
}

function ContactRow({ c, canChange, onChanged }) {
  const [edit, setEdit] = useState(!c);
  const [f, setF] = useState(c ? { name: c.name, email: c.email, group_name: c.group_name, active: c.active } : { name: "", email: "", group_name: "PARTNER", active: true });
  const [error, setError] = useState(null);
  const save = async e => {
    e?.preventDefault();
    setError(null);
    try {
      await adminApi.saveContact(c?.id, { ...f, active: Boolean(f.active) });
      if (!c) setF({ name: "", email: "", group_name: "PARTNER", active: true }); else setEdit(false);
      onChanged();
    } catch (err) { setError(errorText(err)); }
  };
  const remove = async () => {
    if (!window.confirm(`Remove ${c.name} (${c.email})?`)) return;
    try { await adminApi.deleteContact(c.id); onChanged(); } catch (err) { setError(errorText(err)); }
  };
  if (!edit) return (
    <tr><td>{c.name}</td><td>{c.email}</td><td>{c.group_name === "PARTNER" ? "Partner team" : "Staff"}</td><td>{c.active ? "Yes" : "No"}</td>
      {canChange && <td className="adm-row-actions"><button type="button" className="adm-link" onClick={() => setEdit(true)}>Edit</button> <button type="button" className="adm-link" onClick={remove}>Remove</button></td>}</tr>
  );
  return (
    <tr className="adm-edit-row">
      <td><input aria-label="Name" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} placeholder="Name" /></td>
      <td><input aria-label="Email" type="email" value={f.email} onChange={e => setF({ ...f, email: e.target.value })} placeholder="name@jntugv.edu.in" /></td>
      <td><select aria-label="Group" value={f.group_name} onChange={e => setF({ ...f, group_name: e.target.value })}><option value="PARTNER">Partner team</option><option value="STAFF">Staff</option></select></td>
      <td><input aria-label="Active" type="checkbox" checked={Boolean(f.active)} onChange={e => setF({ ...f, active: e.target.checked })} /></td>
      <td className="adm-row-actions"><button type="button" className="adm-btn" onClick={save}>{c ? "Save" : "Add"}</button>{c && <button type="button" className="adm-link" onClick={() => setEdit(false)}>Cancel</button>}{error && <div className="adm-error">{error}</div>}</td>
    </tr>
  );
}

/* ---------------------------- mail log ---------------------------- */

const AUDIENCE_NAMES = { PARTNER: "Partner teams", STAFF: "Staff", STUDENT: "Students", TEST: "Test mails", ADMIN: "Admin accounts" };

function MailLog() {
  const [params, setParams] = useSearchParams();
  const f = { status: params.get("status") || "", audience: params.get("audience") || "", notice: params.get("notice") || "", window: params.get("window") || "",
    from: params.get("from") || "", to: params.get("to") || "", q: params.get("q") || "", page: params.get("page") || "1" };
  const state = useAdminData(() => adminApi.mailLog(Object.fromEntries(Object.entries(f).filter(([, v]) => v))), [params.toString()]);
  const [q, setQ] = useState(f.q);
  const set = changes => { const next = new URLSearchParams(params); for (const [k, v] of Object.entries(changes)) v ? next.set(k, v) : next.delete(k); if (!("page" in changes)) next.delete("page"); setParams(next); };
  const d = state.data;
  const pages = d ? Math.max(1, Math.ceil(d.total / d.size)) : 1;
  const filtered = ["status", "audience", "notice", "window", "from", "to", "q"].some(k => f[k]);
  return (
    <section className="adm-card">
      <h2>Mail log {d && <span className="adm-muted adm-small">{num(d.total)} mails{d.totals.FAILED ? ` · ${num(d.totals.FAILED)} failed` : ""}</span>}</h2>
      <div className="adm-filter-row">
        <label>Result<select value={f.status} onChange={e => set({ status: e.target.value })}><option value="">All</option><option value="SENT">Sent</option><option value="FAILED">Failed</option><option value="SKIPPED">Skipped</option></select></label>
        <label>To<select value={f.audience} onChange={e => set({ audience: e.target.value })}><option value="">Everyone</option>{Object.entries(AUDIENCE_NAMES).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
        <label>Notice<select value={f.notice} onChange={e => set({ notice: e.target.value })}><option value="">All</option><option value="announce">Announcement</option><option value="remind-">Reminders</option><option value="update-">Updates</option><option value="start">Started</option><option value="end">Completed</option><option value="cancel">Cancelled</option><option value="test">Test</option></select></label>
        <label>From<input type="date" value={f.from} onChange={e => set({ from: e.target.value })} /></label>
        <label>To date<input type="date" value={f.to} onChange={e => set({ to: e.target.value })} /></label>
        <form className="adm-search" onSubmit={e => { e.preventDefault(); set({ q: q.trim() }); }}>
          <label>Address<input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Part of an email address" /></label>
          <button type="submit" className="adm-btn adm-btn-quiet">Search</button>
        </form>
      </div>
      {f.window && <p className="adm-active"><button type="button" className="adm-tag" onClick={() => set({ window: "" })}>Maintenance window #{f.window} <span aria-hidden="true">×</span></button></p>}
      {filtered && <p><button type="button" className="adm-link" onClick={() => { setQ(""); setParams(new URLSearchParams()); }}>Clear filters</button></p>}
      {!d ? <Loading state={state} /> : !d.log.length ? <p className="adm-empty">No mails match.</p> : (
        <div className="adm-table-wrap"><table className="adm-table">
          <thead><tr><th>Time</th><th>Notice</th><th>To</th><th>Result</th></tr></thead>
          <tbody>{d.log.map(l => <tr key={l.id}><td className="adm-nowrap">{when(l.createdAt)}</td><td>{noticeName(l.notice)}{l.window_id ? <small className="adm-muted"> · window #{l.window_id}</small> : null}</td><td>{l.recipient}<br /><small className="adm-muted">{AUDIENCE_NAMES[l.audience] || l.audience}</small></td>
            <td><span className={`adm-pill ${{ SENT: "good", FAILED: "bad", SKIPPED: "muted" }[l.status]}`}>{l.status.toLowerCase()}</span>{l.error && <small className="adm-muted"> {l.error}</small>}</td></tr>)}</tbody>
        </table></div>
      )}
      {d && pages > 1 && <Pager page={d.page} pages={pages} onPage={p => set({ page: p > 1 ? String(p) : "" })} />}
    </section>
  );
}

export function Pager({ page, pages, onPage }) {
  return (
    <nav className="adm-pager" aria-label="Pages">
      <button type="button" className="adm-btn adm-btn-quiet" disabled={page <= 1} onClick={() => onPage(page - 1)}>← Previous</button>
      <span>Page {page} of {pages}</span>
      <button type="button" className="adm-btn adm-btn-quiet" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next →</button>
    </nav>
  );
}
