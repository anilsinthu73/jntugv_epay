import React, { useEffect, useState } from "react";
import { apiClient } from "../api/paymentApi";

const when = d => new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) + " IST";

/** Live portal notice: maintenance now, or scheduled within 7 days (set in the admin panel). */
export function MaintenanceBanner() {
  const [notice, setNotice] = useState(null);
  useEffect(() => {
    let active = true;
    const load = () => apiClient.get("/api/system/maintenance").then(r => active && setNotice(r.data)).catch(() => {});
    load();
    const t = setInterval(load, 120000);
    return () => { active = false; clearInterval(t); };
  }, []);
  if (!notice) return null;
  if (notice.active) {
    return (
      <div className="notice notice-warning maintenance-banner" role="alert">
        <strong>{notice.title || "Maintenance"}:</strong> {notice.message}{notice.until ? ` Payments reopen at about ${when(notice.until)}.` : ""}
        {" "}Payments already made are safe; do not pay twice.
      </div>
    );
  }
  const next = notice.upcoming?.[0];
  if (!next) return null;
  return (
    <div className="notice notice-info maintenance-banner" role="status">
      <strong>Scheduled maintenance:</strong> online payments will be unavailable from {when(next.starts_at)} to {when(next.ends_at)}. {next.message}
    </div>
  );
}
