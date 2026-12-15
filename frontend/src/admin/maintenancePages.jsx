import React, { useState } from "react";
import { adminApi, errorText } from "./adminApi";
import { useAdminData, when, num } from "./useAdminData";
import { Loading, PageHead } from "./pages";

const AUDIENCES = [["PARTNER", "Partner portal teams"], ["STAFF", "University staff"], ["STUDENTS", "Students with open payments"]];
const REMINDERS = [[10080, "1 week"], [1440, "1 day"], [180, "3 hours"], [60, "1 hour"], [15, "15 minutes"]];
const NOTICE = { announce: "Announcement", start: "Started", end: "Completed", cancel: "Cancelled", test: "Test" };
const noticeName = n => NOTICE[n] || (n.startsWith("remind-") ? `Reminder (${REMINDERS.find(([m]) => `remind-${m}` === n)?.[1] || n.slice(7) + " min"} before)` : n);
// <input type="datetime-local"> values are entered and shown in India time.
const toIst = v => (v ? new Date(`${v}:00+05:30`).toISOString() : null);
const istInput = offsetMinutes => new Date(Date.now() + 5.5 * 3600000 + offsetMinutes * 60000).toISOString().slice(0, 16);

/* ---------------------------- maintenance ---------------------------- */

export function Maintenance({ user }) {
  const state = useAdminData(() => adminApi.maintenance(), [], { refreshMs: 30000 });
  const canChange = user.role === "admin";
  const d = state.data;
  return (
    <>
      <PageHead title="Maintenance" />
      {!d ? <Loading state={state} /> : (
        <>
          <Toggle current={d.current} paymentsEnabled={d.paymentsEnabled} canChange={canChange} onChanged={state.reload} />
          {canChange && <ScheduleForm mailEnabled={d.mail.enabled} onCreated={state.reload} />}
          <section className="adm-card">
            <h2>Scheduled maintenance</h2>
            {!d.windows.length ? <p className="adm-muted">Nothing scheduled.</p> : (
              <div className="adm-table-wrap"><table className="adm-table">
                <thead><tr><th>Window (IST)</th><th>Title</th><th>Status</th><th>Mails</th><th /></tr></thead>
                <tbody>{d.windows.map(w => (
                  <tr key={w.id}>
                    <td>{when(w.starts_at)}<br /><small className="adm-muted">to {when(w.ends_at)}</small></td>
                    <td>{w.title}<br /><small className="adm-muted">{w.audiences.split(",").map(a => AUDIENCES.find(x => x[0] === a)?.[1] || a).join(", ")}</small></td>
                    <td><span className={`adm-pill ${{ ACTIVE: "bad", SCHEDULED: "warn", COMPLETED: "good", CANCELLED: "muted" }[w.status]}`}>{w.status.toLowerCase()}</span></td>
                    <td>{w.mails.length ? w.mails.map(m => <div key={m.notice + m.status}><small>{noticeName(m.notice)}: {num(m.count)} {m.status.toLowerCase()}</small></div>) : <small className="adm-muted">none yet</small>}</td>
                    <td>{canChange && ["SCHEDULED", "ACTIVE"].includes(w.status) && <CancelWindow w={w} onDone={state.reload} />}</td>
                  </tr>
                ))}</tbody>
              </table></div>
            )}
          </section>
          <section className="adm-card adm-note">
            <h2>What maintenance does</h2>
            <ul>
              <li><strong>Closed:</strong> starting new payments on this portal's forms and from partner portals, and opening the payment page. Students see the maintenance message; partner portals get <code>503 MAINTENANCE</code>.</li>
              <li><strong>Still open:</strong> returns and callbacks from SBI, receipts, status checks and cancel, so a payment already at the bank always completes and is recorded.</li>
              <li><strong>Portal notice:</strong> the public site shows a banner from 7 days before a scheduled window, and a notice while maintenance is on.</li>
              <li><strong>Mails:</strong> an announcement when you schedule, reminders before, and a notice at the start and end. Students are mailed only if their payment is pending or was started in the last 6 hours (at most 500 per notice).</li>
            </ul>
          </section>
        </>
      )}
    </>
  );
}

function Toggle({ current, paymentsEnabled, canChange, onChanged }) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const manualOn = current.active && current.source === "manual";
  async function change(on) {
    if (on && !window.confirm("Pause all new payments now? Students and partner portals will see the maintenance message.")) return;
    setBusy(true); setError(null);
    try { await adminApi.setMaintenance({ on, message: message.trim() || undefined }); setMessage(""); onChanged(); }
    catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }
  return (
    <section className={`adm-card adm-toggle ${current.active ? "on" : "off"}`}>
      <div>
        <h2>Maintenance mode: {current.active ? "ON" : "off"}</h2>
        {current.active
          ? <p><strong>New payments are paused.</strong> {current.message}<br /><small className="adm-muted">{current.source === "manual" ? `Switched on ${when(current.since)} by ${current.by || "an admin"}.` : `Scheduled window until ${when(current.until)}.`}</small></p>
          : <p>Payments are open{paymentsEnabled ? "." : ", but PAYMENTS_ENABLED is off in backend/.env, so they are closed anyway."}</p>}
        {current.active && current.source === "scheduled" && <p className="adm-muted">To end a scheduled window early, cancel it in the list below.</p>}
      </div>
      {canChange && (
        <div className="adm-toggle-actions">
          {!manualOn && <label>Message for students (optional)<textarea rows={2} maxLength={500} value={message} onChange={e => setMessage(e.target.value)} placeholder="Online payments are paused for scheduled maintenance. Please try again later." /></label>}
          <button type="button" className={`adm-btn${manualOn ? "" : " adm-btn-danger"}`} disabled={busy} onClick={() => change(!manualOn)}>
            {busy ? "Saving…" : manualOn ? "Switch maintenance off (open payments)" : "Switch maintenance on now"}
          </button>
          {error && <p className="adm-error" role="alert">{error}</p>}
        </div>
      )}
    </section>
  );
}

function ScheduleForm({ mailEnabled, onCreated }) {
  const blank = { title: "", message: "", starts: istInput(24 * 60), ends: istInput(24 * 60 + 120), audiences: ["PARTNER", "STAFF", "STUDENTS"], reminders: [1440, 60] };
  const [f, setF] = useState(blank);
  const [state, setState] = useState({});
  const toggle = (key, value) => setF(x => ({ ...x, [key]: x[key].includes(value) ? x[key].filter(v => v !== value) : [...x[key], value] }));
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
      <label>Title<input value={f.title} maxLength={150} onChange={e => setF({ ...f, title: e.target.value })} placeholder="Server upgrade" required /></label>
      <label>Message (shown on the portal and in the mails)<textarea rows={3} maxLength={2000} value={f.message} onChange={e => setF({ ...f, message: e.target.value })} placeholder="Online fee payments will be unavailable during this time. Please complete pending payments before it starts." required /></label>
      <fieldset><legend>Send mails to</legend>{AUDIENCES.map(([v, t]) => <label key={v} className="adm-check"><input type="checkbox" checked={f.audiences.includes(v)} onChange={() => toggle("audiences", v)} />{t}</label>)}</fieldset>
      <fieldset><legend>Reminders before the start</legend>{REMINDERS.map(([v, t]) => <label key={v} className="adm-check"><input type="checkbox" checked={f.reminders.includes(v)} onChange={() => toggle("reminders", v)} />{t}</label>)}</fieldset>
      <p className="adm-muted adm-small">The announcement goes out as soon as you schedule. Notices also go out when it starts and ends. Payments pause automatically for the whole window.</p>
      <button type="submit" className="adm-btn" disabled={state.busy}>{state.busy ? "Scheduling…" : "Schedule and announce"}</button>
      {state.error && <p className="adm-error" role="alert">{state.error}</p>}
      {state.done && <p className="adm-ok" role="status">Scheduled. The announcement is being sent.</p>}
    </form>
  );
}

function CancelWindow({ w, onDone }) {
  const [busy, setBusy] = useState(false);
  const cancel = async () => {
    if (!window.confirm(`Cancel "${w.title}"? Everyone already told about it gets a cancellation mail${w.status === "ACTIVE" ? ", and payments reopen now" : ""}.`)) return;
    setBusy(true);
    try { await adminApi.cancelWindow(w.id); onDone(); } catch (err) { window.alert(errorText(err)); setBusy(false); }
  };
  return <button type="button" className="adm-btn adm-btn-quiet" disabled={busy} onClick={cancel}>{w.status === "ACTIVE" ? "End now" : "Cancel"}</button>;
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
      <section className="adm-card">
        <h2>Recent mails</h2>
        {!mail.data ? <Loading state={mail} /> : !mail.data.log.length ? <p className="adm-muted">No mails yet.</p> : (
          <div className="adm-table-wrap"><table className="adm-table">
            <thead><tr><th>Time</th><th>Notice</th><th>To</th><th>Result</th></tr></thead>
            <tbody>{mail.data.log.map(l => <tr key={l.id}><td>{when(l.createdAt)}</td><td>{noticeName(l.notice)}{l.window_id ? <small className="adm-muted"> · #{l.window_id}</small> : null}</td><td>{l.recipient}<br /><small className="adm-muted">{l.audience.toLowerCase()}</small></td>
              <td><span className={`adm-pill ${{ SENT: "good", FAILED: "bad", SKIPPED: "muted" }[l.status]}`}>{l.status.toLowerCase()}</span>{l.error && <small className="adm-muted"> {l.error}</small>}</td></tr>)}</tbody>
          </table></div>
        )}
      </section>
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

/* ---------------------------- audit ---------------------------- */

export function Audit() {
  const state = useAdminData(() => adminApi.audit(), []);
  return (
    <>
      <PageHead title="Audit log"><button type="button" className="adm-btn adm-btn-quiet" onClick={state.reload}>Refresh</button></PageHead>
      {!state.data ? <Loading state={state} /> : (
        <section className="adm-card"><div className="adm-table-wrap"><table className="adm-table">
          <thead><tr><th>Time</th><th>User</th><th>Action</th><th>Detail</th><th>Address</th></tr></thead>
          <tbody>{state.data.entries.map(e => <tr key={e.id} className={e.action.startsWith("login.") ? "adm-warn-row" : ""}><td>{when(e.createdAt)}</td><td>{e.username}</td><td className="adm-mono">{e.action}</td><td>{e.detail || "—"}</td><td className="adm-mono">{e.ip}</td></tr>)}</tbody>
        </table></div></section>
      )}
    </>
  );
}
