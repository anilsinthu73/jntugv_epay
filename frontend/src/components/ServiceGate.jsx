import React from "react";
import { useServices } from "../api/services";
import { StatusPage } from "./StatusPage";
import { SITE } from "../config/site";

/** Shows its page only when the fee category is open (or the browser is in preview mode). */
export function ServiceGate({ category, children }) {
  const { open, loading } = useServices();
  if (loading) {
    return (
      <StatusPage tone="info" icon="lock" code="Please wait" title="Checking this service…">
        Loading the payment service.
      </StatusPage>
    );
  }
  if (open.includes(category)) return children;
  return (
    <StatusPage
      tone="neutral"
      icon="clock"
      code="Opening soon"
      title="This payment service is not open yet"
      actions={[
        { label: "Degree certificates", to: "/certificates", primary: true, icon: "certificate" },
        { label: "Contact support", to: "/contact" },
      ]}
    >
      The University is completing tests of this service and will open it for online payment soon. Watch the official
      notification on {SITE.websiteLabel}. Degree certificates (OD, PC, CMM, migration, transcripts) can be paid now
      through {SITE.examsPortalLabel}.
    </StatusPage>
  );
}

/** Banner shown on every page while this browser is in preview mode. */
export function PreviewBanner() {
  const { preview } = useServices();
  if (!preview) return null;
  return (
    <div className="notice notice-warning preview-banner" role="status">
      <strong>Preview mode.</strong> Services that are not yet public are open in this browser for testing. Payments
      made here are real. <a href="/preview">End preview</a>
    </div>
  );
}
