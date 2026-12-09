import React from "react";
import { StatusPage } from "../components/StatusPage";

export function PageDisabled() {
  return (
    <StatusPage
      tone="neutral"
      icon="ban"
      code="Service unavailable"
      title="This payment service is not open"
      actions={[{ label: "View all payment services", to: "/", primary: true, icon: "home" }, { label: "Contact support", to: "/contact" }]}
    >
      The University has not opened this service for online payment, or it has been closed for now. Check the official
      notification on the University website or contact the section concerned.
    </StatusPage>
  );
}
