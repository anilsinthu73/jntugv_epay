import React, { useState } from "react";
import { Link } from "react-router-dom";
import { PageHero } from "../components/PageHero";
import { Input } from "../components/Input";
import { Button } from "../components/Button";
import { Icon } from "../components/Icon";
import { useServices, startPreview, endPreview } from "../api/services";

// /preview — testers open the services that are not yet public, in their own browser only, for 8 hours.
export function Preview() {
  const { preview } = useServices();
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      await startPreview(key.trim());
      setKey("");
      setMessage("Preview mode is on in this browser for 8 hours.");
    } catch (err) {
      setMessage(err.response?.status === 403 ? "That preview key is not valid." : "Could not start preview. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function stop() {
    setBusy(true);
    await endPreview().catch(() => {});
    setBusy(false);
    setMessage("Preview mode is off.");
  }

  return (
    <div className="form-page">
      <PageHero eyebrow="JNTU-GV · Testing" title="Service preview">
        For University staff testing payment services before they are opened to the public.
      </PageHero>
      <div className="form-card">
        {preview ? (
          <>
            <h2>Preview mode is on</h2>
            <p className="form-note">All payment services are open in this browser. Payments made in preview are real SBI ePay payments.</p>
            <div className="status-actions">
              <Link className="btn btn-primary" to="/"><Icon name="home" />Go to all services</Link>
              <button type="button" className="btn btn-outline" onClick={stop} disabled={busy}>End preview</button>
            </div>
          </>
        ) : (
          <form onSubmit={submit}>
            <h2>Enter the preview key</h2>
            <p className="form-note">The key is issued by the Software Development Cell. Do not share it.</p>
            <Input label="Preview key" type="password" autoComplete="off" value={key} onChange={e => setKey(e.target.value)} required />
            <Button type="submit" disabled={busy}><Icon name="lock" />{busy ? "Checking…" : "Start preview"}</Button>
          </form>
        )}
        {message && <p role="status" className="form-note">{message}</p>}
      </div>
    </div>
  );
}
