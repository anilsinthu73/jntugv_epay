import React from "react";
import { StatusPage } from "../components/StatusPage";
import { SITE } from "../config/site";

// Shown when SBI returns the payer but the response cannot be matched to an order.
export function ErrorPage() {
  return (
    <StatusPage
      tone="danger"
      icon="xCircle"
      code="Payment could not be confirmed"
      title="We could not confirm this payment"
      actions={[
        { label: "Check transaction history", to: "/history", primary: true, icon: "history" },
        { label: "Contact support", to: "/contact", icon: "mail" },
      ]}
      meta={<>If money was debited from your account, <strong>do not pay again</strong>. Write to {SITE.supportEmail} with
        the date, amount and bank reference. The University will verify the transaction with the bank, as set out in the Refund Policy.</>}
    >
      The bank's response for this payment could not be verified, so no receipt can be shown here.
    </StatusPage>
  );
}
