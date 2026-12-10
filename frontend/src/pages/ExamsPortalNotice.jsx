import React from "react";
import { StatusPage } from "../components/StatusPage";
import { SITE } from "../config/site";

// Old links (/exam-fee, /bpharm-examinations, /certificates) land here: these fees are no longer paid on this portal.
export function ExamsPortalNotice({ certificates = false }) {
  return (
    <StatusPage
      tone="info"
      icon={certificates ? "certificate" : "exam"}
      code="Examination portal"
      title={certificates ? "Apply for degree certificates on the examination portal" : "Examination fees are not paid on this portal"}
      actions={[
        { label: `Go to ${SITE.examsPortalLabel}`, href: SITE.examsPortal, primary: true, icon: "exam" },
        { label: "View other payment services", to: "/", icon: "home" },
      ]}
    >
      {certificates ? (
        <>
          Apply for OD, PC, CMM, migration and transcripts on {SITE.examsPortalLabel}. When your application is ready,
          that portal sends you here to pay securely with {SITE.gateway}, and you return to it automatically afterwards.
        </>
      ) : (
        <>Examination fees are handled by the Examination branch. Follow the instructions on {SITE.examsPortalLabel}.</>
      )}
    </StatusPage>
  );
}
