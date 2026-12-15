import React, { useEffect, useState } from "react";
import { NavLink, Navigate, Route, Routes } from "react-router-dom";
import { adminApi, errorText } from "./adminApi";
import { Overview, Payments, PaymentDetail, Reports, Traffic, Partners } from "./pages";
import { Maintenance, Contacts, Audit } from "./maintenancePages";
import "./admin.css";

const NAV = [
  ["", "Overview"],
  ["payments", "Payments"],
  ["reports", "Reports"],
  ["traffic", "API traffic"],
  ["partners", "Partners"],
  ["maintenance", "Maintenance"],
  ["contacts", "Contacts & mail"],
  ["audit", "Audit log", "admin"],
];

/** /admin — University payment administration. Sign-in: password + authenticator code. */
export default function AdminApp() {
  const [user, setUser] = useState(undefined); // undefined = checking, null = signed out
  const [menu, setMenu] = useState(false);

  useEffect(() => {
    document.title = "Admin | JNTU-GV ePay";
    const meta = document.createElement("meta");
    meta.name = "robots"; meta.content = "noindex, nofollow";
    document.head.appendChild(meta);
    adminApi.me().then(r => setUser(r.user)).catch(() => setUser(null));
    const out = () => setUser(null);
    window.addEventListener("admin-signed-out", out);
    return () => { window.removeEventListener("admin-signed-out", out); meta.remove(); };
  }, []);

  if (user === undefined) return <div className="adm-center"><p className="adm-muted">Loading…</p></div>;
  if (!user) return <SignIn onSignedIn={setUser} />;

  const signOut = () => adminApi.logout().finally(() => setUser(null));
  return (
    <div className="adm-shell">
      <header className="adm-top">
        <button type="button" className="adm-menu-btn" aria-expanded={menu} onClick={() => setMenu(m => !m)}>Menu</button>
        <strong>JNTU-GV ePay · Admin</strong>
        <span className="adm-user">{user.display_name || user.username} <small>({user.role === "admin" ? "admin" : "view only"})</small>
          <button type="button" className="adm-btn adm-btn-quiet" onClick={signOut}>Sign out</button></span>
      </header>
      <nav className={`adm-nav${menu ? " open" : ""}`} aria-label="Admin sections" onClick={() => setMenu(false)}>
        {NAV.filter(([, , role]) => !role || role === user.role).map(([path, label]) => (
          <NavLink key={path} to={`/admin/${path}`} end={!path}>{label}</NavLink>
        ))}
        <a href="/" className="adm-nav-foot">Open the public portal ↗</a>
      </nav>
      <main className="adm-main">
        <Routes>
          <Route index element={<Overview />} />
          <Route path="payments" element={<Payments />} />
          <Route path="payments/:id" element={<PaymentDetail user={user} />} />
          <Route path="reports" element={<Reports user={user} />} />
          <Route path="traffic" element={<Traffic />} />
          <Route path="partners" element={<Partners />} />
          <Route path="maintenance" element={<Maintenance user={user} />} />
          <Route path="contacts" element={<Contacts user={user} />} />
          {user.role === "admin" && <Route path="audit" element={<Audit />} />}
          <Route path="*" element={<Navigate to="/admin" replace />} />
        </Routes>
      </main>
    </div>
  );
}

function SignIn({ onSignedIn }) {
  const [form, setForm] = useState({ username: "", password: "", code: "" });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = k => e => setForm(f => ({ ...f, [k]: k === "code" ? e.target.value.replace(/\D/g, "").slice(0, 6) : e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const r = await adminApi.login(form);
      onSignedIn(r.user);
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
        <label>Password<input type="password" autoComplete="current-password" value={form.password} onChange={set("password")} required /></label>
        <label>Authenticator code<input inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" placeholder="6 digits" value={form.code} onChange={set("code")} required /></label>
        {error && <p className="adm-error" role="alert">{error}</p>}
        <button type="submit" className="adm-btn" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
        <p className="adm-muted adm-small">Lost your phone or password? Ask the Software Development Cell to reset it.</p>
      </form>
    </div>
  );
}
