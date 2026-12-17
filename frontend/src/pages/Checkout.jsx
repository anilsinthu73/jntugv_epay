import React, { useEffect, useRef, useState } from "react";
import { useParams, Navigate } from "react-router-dom";
import { getCheckout, cancelCheckout } from "../api/paymentApi";
import { describeApiError } from "../api/apiErrors";
import { PageHero } from "../components/PageHero";
import { PaySummary, payLabel } from "../components/PaySummary";
import { PaymentPolicyConsent } from "../components/PaymentPolicyConsent";
import { PaymentMethods } from "../components/PaymentMethods";
import { Button } from "../components/Button";
import { Icon } from "../components/Icon";
import { StatusPage } from "../components/StatusPage";
import { PROGRAMMES, DEGREE_DOCUMENTS } from "../config/catalog";
import { SITE } from "../config/site";

// Partner portals that can send students here, and how to name them.
const PARTNERS = {
  EXAMS: { name: "Examination portal", url: SITE.examsPortal, label: SITE.examsPortalLabel },
  CPDFCI: { name: "CPDFCI admissions portal", url: SITE.cpdfciPortal, label: SITE.cpdfciPortalLabel },
  SPLSUPPLE: { name: "Special Supplementary Examinations portal", url: SITE.specialSupplePortal, label: SITE.examsPortalLabel },
};

const maskRoll = roll => (roll && roll.length > 4 ? roll.slice(0, 2) + "•".repeat(roll.length - 6) + roll.slice(-4) : roll);

/**
 * /pay/:token — payment page for an order started on another University portal.
 * The partner's server creates the order; the student's browser arrives here with a short-lived link,
 * reviews the fee, and is posted to SBI ePay from this portal (the source SBI has whitelisted).
 */
export function Checkout() {
  const { token } = useParams();
  const [state, setState] = useState({ loading: true });
  const [busy, setBusy] = useState(false);
  const formRef = useRef(null);

  useEffect(() => {
    let active = true;
    getCheckout(token)
      .then(data => active && setState({ ...data }))
      .catch(err => {
        if (!active) return;
        const code = err.response?.data?.code;
        if (code === "CHECKOUT_EXPIRED" || code === "CHECKOUT_INVALID") return setState({ problem: code, summary: err.response.data.summary });
        const route = describeApiError(err);
        setState({ redirect: route.route || "/error/500" });
      });
    return () => { active = false; };
  }, [token]);

  if (state.redirect) return <Navigate to={state.redirect} replace />;

  if (state.loading) {
    return (
      <StatusPage tone="info" icon="lock" code="Secure payment" title="Preparing your payment…">
        Please wait while we load the fee details sent by the University portal.
      </StatusPage>
    );
  }

  const partner = PARTNERS[state.summary?.partner_id] || PARTNERS.EXAMS;
  const backToPartner = { label: `Back to ${partner.label}`, href: partner.url, primary: true, icon: "home" };

  if (state.problem) {
    const expired = state.problem === "CHECKOUT_EXPIRED";
    return (
      <StatusPage
        tone="warning"
        icon="clock"
        code={expired ? "Link expired" : "Invalid link"}
        title={expired ? "This payment link has expired" : "This payment link is not valid"}
        actions={[backToPartner, { label: "Contact support", to: "/contact" }]}
      >
        Payment links are valid for 15 minutes. Go back to the {partner.name} ({partner.label}) and start the payment
        again; you will not be charged twice for the same application.
      </StatusPage>
    );
  }

  const { summary, gateway } = state;
  if (!gateway) {
    // Order already completed or closed: show its receipt instead of paying again.
    const page = summary.status === "SUCCESS" ? "success" : ["FAILED", "CANCELLED", "EXPIRED"].includes(summary.status) ? "failure" : "return";
    return <Navigate to={`/payment/${page}?merchantTxnId=${encodeURIComponent(summary.merchantTxnId)}`} replace />;
  }

  const document = DEGREE_DOCUMENTS[summary.certificate_type]?.name;
  const rows = summary.payment_category === "PROGRAMME" ? [
    ["Name", summary.student_name],
    ["Application no.", summary.student_roll],
    ["Programme", summary.programme_name],
    ["Fee for", summary.fee_name],
    ["Payment ref.", summary.partner_ref],
    ["Order no.", summary.merchantTxnId],
  ] : summary.payment_category === "SPECIAL_SUPPLEMENTARY" ? [
    ["Name", summary.student_name],
    ["Hall ticket", maskRoll(summary.student_roll)],
    ["Programme", PROGRAMMES[summary.course]?.name || summary.course],
    ["Fee for", `Special supplementary examination (${summary.remarks})`],
    ["Application no.", summary.partner_ref],
    ["Order no.", summary.merchantTxnId],
  ] : [
    ["Name", summary.student_name],
    ["Hall ticket", maskRoll(summary.student_roll)],
    ["Programme", PROGRAMMES[summary.course]?.name || summary.course],
    ["Fee for", document || summary.remarks],
    ["Application no.", summary.partner_ref],
    ["Order no.", summary.merchantTxnId],
  ];

  function pay(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    formRef.current.submit();
  }

  // Close the order on this portal, then return to the partner portal with a signed "CANCELLED" result.
  async function cancel(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const { redirect } = await cancelCheckout(token);
      window.location.assign(redirect || partner.url);
    } catch {
      window.location.assign(partner.url);
    }
  }

  return (
    <div className="form-page">
      <PageHero eyebrow={`JNTU-GV · ${partner.name}`} title="Confirm and pay" steps={["Apply on " + partner.label, "Confirm fee", "Pay securely with SBI ePay"]}>
        Your application on {partner.label} is ready for payment. Check the details below, then pay with SBI ePay.
      </PageHero>
      <div className="form-card">
        <h2>Payment details</h2>
        <p className="form-note">
          These details were sent by the {partner.name}. If anything is wrong, go back to {partner.label} and correct it
          before paying.
        </p>
        <form onSubmit={pay}>
          <PaySummary amount={summary.amount} rows={rows} />
          <PaymentMethods />
          <PaymentPolicyConsent />
          <Button type="submit" disabled={busy}><Icon name="lock" />{busy ? "Opening SBI ePay…" : payLabel(summary.amount)}</Button>
          <p className="form-foot">
            <Icon name="shield" /> You will be taken to SBI ePay. After payment you return to {partner.label} automatically.
          </p>
          <p className="form-foot"><a href={partner.url} onClick={cancel}>Cancel and go back to {partner.label}</a></p>
        </form>
      </div>
      <form ref={formRef} method={gateway.method} action={gateway.action} style={{ display: "none" }}>
        {Object.entries(gateway.fields || {}).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      </form>
    </div>
  );
}
