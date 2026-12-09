import React from "react";
import { StatusPage } from "../../components/StatusPage";

export function Maintenance500() {
  return (
    <StatusPage
      tone="info"
      icon="wrench"
      code="Scheduled maintenance"
      title="The portal is under maintenance"
      actions={[{ label: "Try again", onClick: () => window.location.reload(), primary: true, icon: "refresh" }]}
      meta="Payments started before maintenance are not affected. Check your transaction history once the portal is back."
    >
      The e-Payment Portal is being updated. Online payments will resume shortly. Thank you for your patience.
    </StatusPage>
  );
}
