import React, { useEffect, useState } from "react";
import { NavLink, Navigate, Route, Routes } from "react-router-dom";
import { adminApi, errorText } from "./adminApi";
import { Overview, Payments, PaymentDetail, Reports, Traffic, Partners, scopeName } from "./pages";
import { Maintenance, Contacts } from "./maintenancePages";
import { Audit, SystemLog } from "./logPages";
import "./admin.css";

// [path, label, role needed]; grouped in the side menu.
const NAV = [
  ["Payments", [["", "Overview"], ["payments", "Payments"], ["reports", "Reports"]]],
  ["Monitoring", [["traffic", "API traffic"], ["partners", "Partners"], ["logs", "System log", "admin"], ["audit", "Audit log", "admin"]]],
  ["Portal", [["maintenance", "Maintenance & notices"], ["contacts", "Contacts & mail"]]],
];

/** /admin — University payment administration. Sign-in: password + authenticator code. */
export default function AdminApp() {
  const [user, setUser] = useState(undefined); // undefined = checking, null = signed out
  const [setup, setSetup] = useState(null);     // first sign-in: { username, display_name }
  const [menu, setMenu] = useState(false);

  useEffect(() => {
    document.title = "Admin | JntugvEpay";
    const meta = document.createElement("meta");
    meta.name = "robots"; meta.content = "noindex, nofollow";
    document.head.appendChild(meta);
    adminApi.me().then(r => setUser(r.user)).catch(err => {
      // A setup session (one-time password accepted, QR not yet confirmed) continues where it left off.
      if (err.response?.data?.code === "ADMIN_SETUP") setSetup({});
      setUser(null);
    });
    const out = () => { setSetup(null); setUser(null); };
    window.addEventListener("admin-signed-out", out);
    return () => { window.removeEventListener("admin-signed-out", out); meta.remove(); };
  }, []);

  if (user === undefined) return <div className="adm-center"><p className="adm-muted">Loading…</p></div>;
  if (!user && setup) return <Setup who={setup} onDone={u => { setSetup(null); setUser(u); }} onCancel={() => adminApi.logout().finally(() => setSetup(null))} />;
  if (!user) return <SignIn onSignedIn={setUser} onSetup={setSetup} />;

  const signOut = () => adminApi.logout().finally(() => setUser(null));
  // Team accounts (e.g. the Special Supplementary team) see only their own payments, read only.
  const scoped = Boolean(user.payment_scope);
  const nav = NAV.map(([group, items]) => [group, items.filter(([path, , role]) => (scoped ? path === "payments" : !role || role === user.role))])
    .filter(([, items]) => items.length);
  return (
    <div className="adm-shell">
      <header className="adm-top">
        <button type="button" className="adm-menu-btn" aria-expanded={menu} onClick={() => setMenu(m => !m)}>Menu</button>
        <strong>JntugvEpay · Admin</strong>
        <span className="adm-user">{user.display_name || user.username} <small>({scoped ? `view only · ${scopeName(user.payment_scope)}` : user.role === "admin" ? "admin" : "view only"})</small>
          <button type="button" className="adm-btn adm-btn-quiet" onClick={signOut}>Sign out</button></span>
      </header>
      <nav className={`adm-nav${menu ? " open" : ""}`} aria-label="Admin sections" onClick={() => setMenu(false)}>
        {nav.map(([group, items]) => (
          <div key={group} className="adm-nav-group">
            {!scoped && <span className="adm-nav-title">{group}</span>}
            {items.map(([path, label]) => <NavLink key={path} to={`/admin/${path}`} end={!path}>{label}</NavLink>)}
          </div>
        ))}
        <a href="/" className="adm-nav-foot">Open the public portal ↗</a>
      </nav>
      <main className="adm-main">
        {scoped ? (
          <Routes>
            <Route path="payments" element={<Payments user={user} />} />
            <Route path="payments/:id" element={<PaymentDetail user={user} />} />
            <Route path="*" element={<Navigate to="/admin/payments" replace />} />
          </Routes>
        ) : (
        <Routes>
          <Route index element={<Overview />} />
          <Route path="payments" element={<Payments user={user} />} />
          <Route path="payments/:id" element={<PaymentDetail user={user} />} />
          <Route path="reports" element={<Reports user={user} />} />
          <Route path="traffic" element={<Traffic />} />
          <Route path="partners" element={<Partners />} />
          <Route path="maintenance" element={<Maintenance user={user} />} />
          <Route path="contacts" element={<Contacts user={user} />} />
          {user.role === "admin" && <Route path="audit" element={<Audit />} />}
          {user.role === "admin" && <Route path="logs" element={<SystemLog />} />}
          <Route path="*" element={<Navigate to="/admin" replace />} />
        </Routes>
        )}
      </main>
    </div>
  );
}

function SignIn({ onSignedIn, onSetup }) {
  const [form, setForm] = useState({ username: "", password: "", code: "" });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const set = k => e => setForm(f => ({ ...f, [k]: k === "code" ? e.target.value.replace(/\D/g, "").slice(0, 6) : e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const r = await adminApi.login(form);
      if (r.setup) onSetup(r.user); else onSignedIn(r.user);
    } catch (err) {
      setError(errorText(err));
      setForm(f => ({ ...f, code: "" }));
    } finally { setBusy(false); }
  }

  return (
    <div className="adm-center">
      <form className="adm-card adm-signin" onSubmit={submit}>
        <h1>Payment administration</h1>
        <p className="adm-muted">JNTU-GV e-Payment Portal. Authorised University staff only; every sign-in is recorded.</p>
        <label>Username<input autoComplete="username" value={form.username} onChange={set("username")} required autoFocus /></label>
        <label>Password
          <span className="adm-pw">
            <input type={showPw ? "text" : "password"} autoComplete="current-password" spellCheck={false} autoCapitalize="off" value={form.password} onChange={set("password")} required />
            <button type="button" className="adm-pw-toggle" onClick={() => setShowPw(v => !v)} aria-pressed={showPw}>{showPw ? "Hide" : "Show"}</button>
          </span></label>
        <label>Authenticator code<input inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" placeholder="6 digits" value={form.code} onChange={set("code")} />
          <small className="adm-hint">First sign-in with a one-time password? Leave this empty: you will set up the authenticator next.</small></label>
        {error && <p className="adm-error" role="alert">{error}</p>}
        <button type="submit" className="adm-btn" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
        <p className="adm-muted adm-small">Lost your phone or password? Ask the Software Development Cell to reset it.</p>
      </form>
    </div>
  );
}

// First sign-in: scan the QR code, choose a password, confirm with the first 6-digit code.
function Setup({ who, onDone, onCancel }) {
  const [info, setInfo] = useState(null);
  const [error, setError] = useState(null);
  const [form, setForm] = useState({ password: "", confirm: "", code: "" });
  const [busy, setBusy] = useState(false);
  const [showKey, setShowKey] = useState(false);

  useEffect(() => {
    adminApi.setupStart().then(setInfo).catch(err => setError(errorText(err)));
  }, []);

  async function submit(e) {
    e.preventDefault();
    if (form.password !== form.confirm) return setError("The two passwords do not match.");
    setBusy(true); setError(null);
    try {
      const r = await adminApi.setupFinish({ password: form.password, code: form.code });
      onDone(r.user);
    } catch (err) {
      setError(errorText(err));
      setForm(f => ({ ...f, code: "" }));
    } finally { setBusy(false); }
  }

  const qrSrc = info && `data:image/svg+xml;base64,${btoa(info.qr)}`;
  return (
    <div className="adm-center">
      <form className="adm-card adm-signin adm-setup" onSubmit={submit}>
        <h1>Set up your sign-in</h1>
        <p className="adm-muted">Welcome{info ? `, ${info.username}` : who?.username ? `, ${who.username}` : ""}. Your one-time password works only for this setup (15 minutes).</p>
        {!info && !error && <p className="adm-muted">Preparing your QR code…</p>}
        {info && (
          <>
            <ol className="adm-steps">
              <li>Install <strong>Google Authenticator</strong> or <strong>Microsoft Authenticator</strong> on your phone.</li>
              <li>In the app, tap <strong>+</strong> and <strong>Scan a QR code</strong>, then scan this code:</li>
            </ol>
            <img className="adm-qr" src={qrSrc} alt={`QR code to add ${info.issuer} (${info.username}) to an authenticator app`} width="220" height="220" />
            <p className="adm-small">
              Can't scan? <button type="button" className="adm-link" onClick={() => setShowKey(s => !s)}>{showKey ? "Hide the setup key" : "Enter a setup key instead"}</button>
            </p>
            {showKey && <p className="adm-small">Account: {info.username} · Key: <code className="adm-mono adm-key">{info.key}</code> · Type: time based</p>}
            <ol className="adm-steps" start={3}>
              <li>Choose your own password (at least 12 characters, letters and digits).</li>
              <li>Enter the 6-digit code the app now shows for <strong>{info.issuer}</strong>.</li>
            </ol>
            <label>New password<input type="password" autoComplete="new-password" minLength={12} value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} required /></label>
            <label>Repeat new password<input type="password" autoComplete="new-password" minLength={12} value={form.confirm} onChange={e => setForm({ ...form, confirm: e.target.value })} required /></label>
            <label>6-digit code from the app<input inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" placeholder="6 digits" value={form.code} onChange={e => setForm({ ...form, code: e.target.value.replace(/\D/g, "").slice(0, 6) })} required /></label>
          </>
        )}
        {error && <p className="adm-error" role="alert">{error}</p>}
        {info && <button type="submit" className="adm-btn" disabled={busy}>{busy ? "Saving…" : "Finish setup and sign in"}</button>}
        <button type="button" className="adm-link" onClick={onCancel}>Cancel and return to sign-in</button>
        <p className="adm-muted adm-small">From now on you sign in with your username, your new password and the code from the app.</p>
      </form>
    </div>
  );
}
