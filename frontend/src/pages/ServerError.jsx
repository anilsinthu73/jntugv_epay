import React from "react";
import { StatusPage } from "../components/StatusPage";

export function ServerError() {
  return (
    <StatusPage
      tone="danger"
      icon="alert"
      code="Error 500 · Server error"
      title="Something went wrong on our side"
      actions={[
        { label: "Try again", onClick: () => window.history.back(), primary: true, icon: "refresh" },
        { label: "Check transaction history", to: "/history", icon: "history" },
      ]}
      meta="If you were making a payment, check your transaction history before trying again, so you are not charged twice."
    >
      The portal could not complete your request. Please try again in a few minutes.
    </StatusPage>
  );
}
