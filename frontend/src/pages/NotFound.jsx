import React from "react";
import { useLocation } from "react-router-dom";
import { StatusPage } from "../components/StatusPage";

export function NotFound() {
  const { pathname } = useLocation();
  return (
    <StatusPage
      tone="neutral"
      icon="search"
      code="Error 404 · Page not found"
      title="We couldn't find that page"
      actions={[{ label: "View all payment services", to: "/", primary: true, icon: "home" }, { label: "Help & FAQ", to: "/faq" }]}
      meta={<>Requested address: <span className="mono">{pathname}</span></>}
    >
      The link may be mistyped or out of date. Open the payment service from the list on the home page or from your
      section's official notice.
    </StatusPage>
  );
}
