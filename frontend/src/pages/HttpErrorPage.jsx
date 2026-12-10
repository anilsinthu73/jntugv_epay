import React from "react";
import { useLocation, useParams } from "react-router-dom";
import { StatusPage } from "../components/StatusPage";
import { SITE } from "../config/site";

const CHECK_HISTORY = "If you were making a payment, check your transaction history before trying again, so you are not charged twice.";

// One entry per error the portal can meet. `payment: true` adds the "don't pay twice" note.
const ERRORS = {
  400: { tone: "warning", icon: "alert", label: "Error 400 · Bad request", title: "The request could not be understood",
    body: "The details sent to the portal were incomplete or malformed. Go back, check the form and try again." },
  401: { tone: "warning", icon: "lock", label: "Error 401 · Sign-in required", title: "You need to verify your identity",
    body: "This information is available only after verification." },
  403: { tone: "warning", icon: "lock", label: "Error 403 · Access denied", title: "You don't have access to this",
    body: "For your privacy, receipts and payment details open only in the browser that made the payment. Use the receipt link or transaction history in that browser." },
  404: { tone: "neutral", icon: "search", label: "Error 404 · Not found", title: "We couldn't find what you asked for",
    body: "The order or page you requested doesn't exist, or the link is incomplete." },
  405: { tone: "warning", icon: "ban", label: "Error 405 · Not allowed", title: "This action isn't allowed here",
    body: "Please start the payment again from the official payment page." },
  408: { tone: "warning", icon: "clock", label: "Error 408 · Request timed out", title: "The request took too long", payment: true,
    body: "The portal did not receive your request in time. Please try again." },
  409: { tone: "warning", icon: "alert", label: "Error 409 · Conflict", title: "This request conflicts with an existing one", payment: true,
    body: "A matching request is already being processed." },
  413: { tone: "warning", icon: "alert", label: "Error 413 · Request too large", title: "The details sent were too large",
    body: "Shorten long text such as remarks or names, then try again." },
  429: { tone: "warning", icon: "clock", label: "Error 429 · Too many requests", title: "Too many attempts. Please wait.", payment: true,
    body: "Several requests were made from your network in a short time. Wait a few minutes and try again. Students in a shared lab may see this when many pay at once." },
  500: { tone: "danger", icon: "alert", label: "Error 500 · Server error", title: "Something went wrong on our side", payment: true,
    body: "The portal could not complete your request. Please try again in a few minutes." },
  501: { tone: "danger", icon: "alert", label: "Error 501 · Not implemented", title: "This service isn't available yet",
    body: "The portal does not support this request." },
  503: { tone: "warning", icon: "plug", label: "Error 503 · Service unavailable", title: "The service is temporarily unavailable",
    body: "The payment service is not accepting requests right now. Please try again shortly. You have not been charged." },
  network: { tone: "warning", icon: "plug", label: "No connection", title: "We couldn't reach the portal", payment: true,
    body: "Check your internet or mobile data connection, then try again." },
  timeout: { tone: "warning", icon: "clock", label: "Request timed out", title: "The portal took too long to respond", payment: true,
    body: "Your request may still have been received. Please wait a minute before trying again." },
  gateway: { tone: "danger", icon: "bank", label: "Bank redirect blocked", title: "We couldn't open SBI ePay securely", payment: true,
    body: "The payment page returned by the server failed our security checks, so you were not sent to it. No money has been taken by this step." },
};

function entryFor(code) {
  if (ERRORS[code]) return ERRORS[code];
  const n = Number(code);
  if (n >= 500 && n < 600) return { ...ERRORS[500], label: `Error ${n} · Server error` };
  if (n >= 400 && n < 500) return { ...ERRORS[400], label: `Error ${n} · Request not accepted`, title: "The request was not accepted" };
  return null;
}

/** /error/:code — the page shown for any API error (see api/apiErrors.js). */
export function HttpErrorPage({ code: fixedCode }) {
  const params = useParams();
  const { state } = useLocation();
  const code = fixedCode || params.code;
  const entry = entryFor(code) || ERRORS[404];
  const from = typeof state?.from === "string" && state.from.startsWith("/") ? state.from : null;

  const actions = [
    from
      ? { label: "Back to the form", to: from, primary: true, icon: "arrowLeft" }
      : { label: "Try again", onClick: () => window.history.back(), primary: true, icon: "refresh" },
    entry.payment ? { label: "Transaction history", to: "/history", icon: "history" } : { label: "Home", to: "/", icon: "home" },
    { label: "Contact support", to: "/contact", icon: "mail" },
  ];

  return (
    <StatusPage tone={entry.tone} icon={entry.icon} code={entry.label} title={entry.title} actions={actions}
      meta={entry.payment ? CHECK_HISTORY : <>Need help? Write to {SITE.supportEmail}.</>}>
      {entry.body}
    </StatusPage>
  );
}
