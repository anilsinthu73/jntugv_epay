import React, { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { getPaymentStatus } from "../api/paymentApi";
import { Icon } from "../components/Icon";
import { StatusPage } from "../components/StatusPage";
import { SITE } from "../config/site";

const STATES = {
  SUCCESS: { tone: "success", icon: "checkCircle", title: "Payment successful", doc: "Payment receipt",
    text: "Your payment has been received by the University. Keep this receipt for your records." },
  FAILED: { tone: "danger", icon: "xCircle", title: "Payment not completed", doc: "Transaction advice",
    text: "The bank reported that this payment did not go through. If money was debited, do not pay again; contact support with the order reference." },
  REFUNDED: { tone: "info", icon: "refresh", title: "Payment refunded", doc: "Transaction advice",
    text: "This payment has been refunded to the original payment method." },
  PENDING: { tone: "warning", icon: "clock", title: "Payment being confirmed", doc: "Transaction advice",
    text: "The bank has not yet confirmed this payment. Do not pay again; check again in a few minutes." },
};

const formatAmount = value => Number(value).toLocaleString("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2 });
const formatDate = value => value ? new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "—";
const formatCategory = value => (value || "—").replaceAll("_", " ").toLowerCase().replace(/\b\w/g, c => c.toUpperCase());

export function VerifiedReceipt() {
  const [params] = useSearchParams();
  const id = params.get("merchantTxnId");
  const [attempt, refresh] = useState(0);
  const [result, setResult] = useState(null);

  useEffect(() => {
    let active = true;
    setResult(null);
    if (id) getPaymentStatus(id)
      .then(record => { if (active) setResult({ id, record }); })
      .catch(err => { if (active) setResult({ id, httpStatus: err.response?.status }); });
    return () => { active = false; };
  }, [id, attempt]);

  if (!id) {
    return (
      <StatusPage tone="neutral" icon="receipt" code="No order selected" title="No payment to show"
        actions={[{ label: "Transaction history", to: "/history", primary: true, icon: "history" }, { label: "Home", to: "/" }]}>
        Open a receipt from your transaction history, or from the link you were returned to after paying.
      </StatusPage>
    );
  }

  if (result?.id !== id) {
    return (
      <section className="status-page" role="status" aria-live="polite">
        <div className="status-card"><div className="status-card-body">
          <div className="spinner" style={{ margin: "0 auto 1rem" }} />
          <h1>Checking payment status…</h1>
          <p className="status-message">Fetching the latest status of order <span className="mono">{id}</span>.</p>
        </div></div>
      </section>
    );
  }

  const record = result.record;
  if (!record && result.httpStatus === 403) {
    return (
      <StatusPage tone="warning" icon="lock" code="Error 403 · Receipt protected" title="This receipt opens only in the paying browser"
        actions={[{ label: "Transaction history", to: "/history", primary: true, icon: "history" }, { label: "Contact support", to: "/contact", icon: "mail" }]}
        meta={<>Order reference: <span className="mono">{id}</span></>}>
        For your privacy, a receipt can be viewed only in the browser used to make the payment. Open it there, or
        contact support with the order reference below. Please do not pay again.
      </StatusPage>
    );
  }
  if (!record && result.httpStatus === 404) {
    return (
      <StatusPage tone="neutral" icon="search" code="Error 404 · Order not found" title="We couldn't find this order"
        actions={[{ label: "Transaction history", to: "/history", primary: true, icon: "history" }, { label: "Contact support", to: "/contact", icon: "mail" }]}
        meta={<>Order reference: <span className="mono">{id}</span></>}>
        No payment exists with this order reference. Check that the link is complete. If money was debited, contact
        support with the order reference and your bank reference.
      </StatusPage>
    );
  }
  if (!record) {
    return (
      <StatusPage tone="warning" icon="alert" code="Status unavailable" title="We couldn't load this order"
        actions={[{ label: "Check again", onClick: () => refresh(n => n + 1), primary: true, icon: "refresh" }, { label: "Contact support", to: "/contact", icon: "mail" }]}
        meta={<>Order reference: <span className="mono">{id}</span></>}>
        The order could not be retrieved right now. Please do not pay again; check again shortly or contact support
        with the order reference below.
      </StatusPage>
    );
  }

  const state = STATES[record.status] || STATES.PENDING;
  const paid = record.status === "SUCCESS";

  return (
    <section className={`receipt${paid ? " receipt-print-root" : ""}`}>
      <article className={`receipt-doc tone-${state.tone}`} aria-labelledby="receipt-title">
        <header className="receipt-letterhead">
          <img src="/jntugv-logo.png" alt={`${SITE.universityShort} seal`} width="64" height="64" />
          <div>
            <h2>{SITE.university}</h2>
            <p>{SITE.portal} · {SITE.websiteLabel}</p>
          </div>
          <div className="receipt-doc-title">
            <b>{state.doc}</b>
            <span>Generated {formatDate(new Date())}</span>
          </div>
        </header>

        <div className="receipt-status">
          <Icon name={state.icon} />
          <div>
            <h1 id="receipt-title">{state.title}</h1>
            <p>{state.text}</p>
          </div>
          <div className="receipt-amount">
            <small>Amount</small>
            <b>{formatAmount(record.amount)}</b>
          </div>
        </div>

        <dl className="receipt-table">
          <div><dt>Order reference</dt><dd className="mono">{record.merchantTxnId}</dd></div>
          <div><dt>Bank reference</dt><dd className="mono">{record.bankTxnId || "—"}</dd></div>
          <div><dt>Fee category</dt><dd>{formatCategory(record.payment_category)}</dd></div>
          <div><dt>Status</dt><dd>{record.status}</dd></div>
          <div><dt>Order date</dt><dd>{formatDate(record.createdAt)}</dd></div>
          <div><dt>Payment gateway</dt><dd>{SITE.gateway}</dd></div>
        </dl>

        <footer className="receipt-foot">
          <span>This is a computer-generated document and does not require a signature.</span>
          <span>Queries: {SITE.supportEmail}</span>
        </footer>
      </article>

      <div className="receipt-actions">
        {paid && <button type="button" className="btn btn-primary" onClick={() => window.print()}><Icon name="print" />Print / save as PDF</button>}
        {!paid && <button type="button" className="btn btn-primary" onClick={() => refresh(n => n + 1)}><Icon name="refresh" />Check again</button>}
        <Link className="btn btn-outline" to="/history"><Icon name="history" />Transaction history</Link>
        <Link className="btn btn-outline" to="/"><Icon name="home" />Make another payment</Link>
      </div>
      {!paid && (
        <div className="notice notice-info receipt-help">
          <Icon name="info" />
          <span>Need help? <Link to="/contact">Contact support</Link> and quote order reference <span className="mono">{record.merchantTxnId}</span>.</span>
        </div>
      )}
    </section>
  );
}
