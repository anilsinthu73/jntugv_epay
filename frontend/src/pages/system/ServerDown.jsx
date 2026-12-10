import React from "react";
import { StatusPage } from "../../components/StatusPage";

export function ServerDown() {
  return (
    <StatusPage
      tone="warning"
      icon="plug"
      code="Error 503 · Service unavailable"
      title="The payment service is temporarily unavailable"
      actions={[{ label: "Try again", onClick: () => window.location.reload(), primary: true, icon: "refresh" }, { label: "Home", to: "/" }]}
      meta="No payment is started while the service is unavailable, so you will not be charged."
    >
      The portal cannot reach the payment server right now. This is usually brief; please try again shortly.
    </StatusPage>
  );
}
