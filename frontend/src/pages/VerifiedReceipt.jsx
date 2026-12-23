import React, { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { getPaymentStatus } from "../api/paymentApi";
import { Icon } from "../components/Icon";
import { StatusPage } from "../components/StatusPage";
import { SITE } from "../config/site";
import { PROGRAMMES, EXAM_TYPES, DEGREE_DOCUMENTS, CERTIFICATE_COURSES } from "../config/catalog";
import { payModeLabel, bankName, amountInWords, formatINR, maskMobile, transactionCharges } from "../config/receiptFormat";

const STATES = {
  SUCCESS: { tone: "success", icon: "checkCircle", title: "Payment successful", doc: "Payment receipt",
    text: "Your payment has been received by the University. Keep this receipt for your records." },
  FAILED: { tone: "danger", icon: "xCircle", title: "Payment not completed", doc: "Transaction advice",
    text: "The bank reported that this payment did not go through. If money was debited, do not pay again; contact support with the order reference." },
  REFUNDED: { tone: "info", icon: "refresh", title: "Payment refunded", doc: "Transaction advice",
    text: "This payment has been refunded to the original payment method." },
  CANCELLED: { tone: "danger", icon: "xCircle", title: "Payment cancelled", doc: "Transaction advice",
    text: "This payment was cancelled before it was completed. If money was debited, do not pay again; contact support with the order reference. Otherwise start again from the portal where you applied." },
  EXPIRED: { tone: "danger", icon: "clock", title: "Payment not completed", doc: "Transaction advice",
    text: "This payment was started but never completed, so it was closed. If money was debited, do not pay again; contact support with the order reference. Otherwise start again from the portal where you applied." },
  PENDING: { tone: "warning", icon: "clock", title: "Payment being confirmed", doc: "Transaction advice",
    text: "The bank has not yet confirmed this payment. Do not pay again; check again in a few minutes." },
};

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

  return <ReceiptView record={record} onRefresh={() => refresh(n => n + 1)} />;
}

/** The receipt document itself (also used for print / save as PDF). */
export function ReceiptView({ record, onRefresh }) {
  const state = STATES[record.status] || STATES.PENDING;
  const paid = record.status === "SUCCESS";
  const bank = record.bank || {};
  const mode = payModeLabel(record.payment_mode || bank.payMode);
  const charges = transactionCharges({ payMode: record.payment_mode || bank.payMode, serviceCharge: bank.serviceCharge, gst: bank.gst, amount: record.amount });
  const paidOn = bank.transactionDate ? formatBankDate(bank.transactionDate) : formatDate(record.updatedAt || record.createdAt);
  // ATRN = SBI ePay's transaction reference: THE number for verifying this payment with SBI ePay.
  // The bank reference is only the payer's bank's own number and does not verify the payment.
  const atrn = bank.sbiReference || record.bankTxnId;
  // Partner test payment (Rs 1-10): a real SBI payment, but never a fee receipt.
  const test = record.is_test === true;

  return (
    <section className="receipt">
      <article className={`receipt-doc tone-${state.tone}${test ? " receipt-test" : ""}`} aria-labelledby="receipt-title">
        {test && (
          <div className="receipt-test-banner" role="note">
            <strong>TEST PAYMENT – not a fee receipt</strong>
            <span>A {formatINR(record.amount)} test of the payment connection{record.test_fee ? `, standing in for the real fee of ${formatINR(record.test_fee)}` : ""}. It does not pay any fee or application; the real fee must still be paid.</span>
          </div>
        )}
        <header className="receipt-letterhead">
          <img src="/jntugv-logo.png" alt={`${SITE.universityShort} seal`} width="64" height="64" />
          <div>
            <h2>{SITE.university}</h2>
            <p>Dwarapudi, Vizianagaram – 535003 · {SITE.websiteLabel}</p>
          </div>
          <div className="receipt-doc-title">
            <b>{test ? "Test payment advice" : paid ? "e-Receipt" : state.doc}</b>
            <span>Online payment through {SITE.gateway}</span>
            <span>Date: {paidOn}</span>
          </div>
        </header>

        <div className="receipt-status">
          <Icon name={state.icon} />
          <div>
            <h1 id="receipt-title">{state.title}</h1>
            <p>{state.text}</p>
          </div>
          <div className="receipt-amount">
            <small>{paid ? "Total paid" : "Amount"}</small>
            <b>{formatINR(charges.totalPaid)}</b>
          </div>
        </div>

        <div className="receipt-keyrefs">
          <div className="receipt-atrn">
            <small>SBI ePay ATRN · payment verification number</small>
            <b className="mono">{atrn || "Not issued"}</b>
            <span>Quote the ATRN to verify this payment with SBI ePay</span>
          </div>
          <div>
            <small>Order / receipt number</small>
            <b className="mono">{record.merchantTxnId}</b>
          </div>
        </div>

        <ReceiptSection title="Transaction details">
          <Row label="Bank reference number" value={bank.bankReferenceNumber && <><span className="mono">{bank.bankReferenceNumber}</span><small className="receipt-sub">Issued by the payer's bank; not a verification number</small></>} />
          <Row label="Payment mode" value={mode && <><b>{mode.name}</b>{mode.description && mode.description !== mode.name && <small className="receipt-sub">{mode.description}</small>}</>} />
          <Row label="Bank" value={bankName(bank.bankCode)} />
          <Row label="Transaction date & time" value={paidOn} />
          <Row label="Status" value={<>{record.status}{bank.statusDescription && <small className="receipt-sub">{bank.statusDescription} (as reported by SBI)</small>}</>} />
          <Row label="Order created" value={formatDate(record.createdAt)} />
        </ReceiptSection>

        <ReceiptSection title={record.payment_category === "AFFILIATION" ? "College details" : "Payer details"}>
          {payerRows(record).map(([label, value, mono]) => <Row key={label} label={label} value={value} mono={mono} />)}
        </ReceiptSection>

        <ReceiptSection title="Fee particulars">
          <Row label="Category" value={categoryLabel(record.payment_category)} />
          {particularRows(record).map(([label, value]) => <Row key={label} label={label} value={value} />)}
        </ReceiptSection>

        <section className="receipt-section">
          <h3>Payment breakdown</h3>
        </section>
        <table className="receipt-amounts">
          <tbody>
            <tr><th scope="row">University fee{record.payment_category ? ` (${categoryLabel(record.payment_category)})` : ""}</th><td>{formatINR(record.amount)}</td></tr>
            <tr>
              <th scope="row">Transaction charge{mode ? ` – ${mode.name}` : ""}</th>
              <td>{charges.total ? formatINR(charges.fee) : "Nil"}</td>
            </tr>
            <tr>
              <th scope="row">GST on transaction charge{charges.fee > 0 && charges.tax > 0 ? ` @ ${Math.round((charges.tax / charges.fee) * 100)}%` : ""}</th>
              <td>{charges.total ? formatINR(charges.tax) : "Nil"}</td>
            </tr>
            <tr>
              <th scope="row">Total transaction charges{charges.bearer === "University" && <small className="receipt-sub">Paid by the University; not collected from the student</small>}</th>
              <td>{charges.total ? formatINR(charges.total) : "Nil"}</td>
            </tr>
            <tr className="receipt-total">
              <th scope="row">Total amount paid (in figures)<small className="receipt-sub">University fee{charges.bearer === "Student" ? " + transaction charges + GST" : ""}</small></th>
              <td>{formatINR(charges.totalPaid)}</td>
            </tr>
            <tr><th scope="row">Total amount paid (in words)</th><td>{amountInWords(charges.totalPaid)}</td></tr>
          </tbody>
        </table>

        <footer className="receipt-foot">
          <span>This is a computer-generated receipt and does not require a signature. Verify the payment with the SBI ePay ATRN and the order number.</span>
          <span>University: {SITE.supportEmail}</span>
          <span>SBI ePay: sbiepay@sbi.co.in · 022-2752 3725 (quote the ATRN)</span>
        </footer>
      </article>

      <div className="receipt-actions">
        {!paid && <button type="button" className="btn btn-primary" onClick={() => onRefresh()}><Icon name="refresh" />Check again</button>}
        <button type="button" className={`btn ${paid ? "btn-primary" : "btn-outline"}`} onClick={() => window.print()}><Icon name="print" />Print / save as PDF (A4)</button>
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

function ReceiptSection({ title, children }) {
  const rows = React.Children.toArray(children).filter(Boolean);
  if (!rows.length) return null;
  return (
    <section className="receipt-section">
      <h3>{title}</h3>
      <dl className="receipt-table">{rows}</dl>
    </section>
  );
}

function Row({ label, value, mono }) {
  if (value === null || value === undefined || value === "") return null;
  return <div><dt>{label}</dt><dd className={mono ? "mono" : undefined}>{value}</dd></div>;
}

const CATEGORY_LABELS = {
  UNIVERSITY_EXAMINATION: "University examination fee",
  CERTIFICATE: "University certificate fee",
  PHD_FEE: "Ph.D. fee",
  ADMISSION: "Admission fee",
  AFFILIATION: "College affiliation fee",
  PGCP_COURSE: "Certificate course fee",
  HOSTEL_FEE: "Hostel fee",
  OTHER_FEE: "Challan / miscellaneous fee",
  PROGRAMME: "Programme fee",
  SPECIAL_SUPPLEMENTARY: "Special supplementary examination fee",
};
// Partner programmes (payment_category PROGRAMME); fee codes are stored as the payment type.
const PARTNER_PROGRAMMES = {
  CPDFCI: {
    name: "Certificate Programme in Digital Forensics & Cyber Investigation (CPDFCI)",
    fees: { REGISTRATION: "Registration fee", COURSE_FEE: "Course fee" },
  },
};
const categoryLabel = value => CATEGORY_LABELS[value] || formatCategory(value);
const programmeName = code => PROGRAMMES[code]?.name || PARTNER_PROGRAMMES[code]?.name || code;
const yearSem = (year, sem) => [year && `${year} Year`, sem && `Semester ${sem}`].filter(Boolean).join(" · ");

function payerRows(r) {
  if (r.payment_category === "AFFILIATION") {
    return [["College code", r.student_roll, true], ["College name", r.student_name], ["Mobile number", maskMobile(r.mobile)], ["Email", r.email]];
  }
  const idLabel = r.payment_category === "PHD_FEE" ? "Registration number"
    : r.payment_category === "ADMISSION" || r.payment_category === "PROGRAMME" ? "Application / admission number"
    : "Roll number / hall ticket";
  return [
    [idLabel, r.student_roll, true],
    ["Name", r.student_name],
    ["Mobile number", maskMobile(r.mobile)],
    ["Email", r.email],
    ["Programme", r.course && programmeName(r.course)],
    ["Year / semester", yearSem(r.current_year, r.semester)],
    ["Branch", r.branch_name],
    ["College", [r.college_name, r.college_code && `(${r.college_code})`].filter(Boolean).join(" ")],
  ];
}

function particularRows(r) {
  const d = r.detail || {};
  const rows = [];
  switch (r.payment_category) {
    case "UNIVERSITY_EXAMINATION":
      rows.push(["Examination", EXAM_TYPES[d.exam_type]?.name || d.exam_type], ["Year / semester", yearSem(d.year, d.semester)]);
      break;
    case "CERTIFICATE":
      rows.push(["Certificate type", DEGREE_DOCUMENTS[d.certificate_type]?.name || d.certificate_type], ["Purpose", d.purpose],
        ["Approval letter reference", d.approval_letter_ref]);
      break;
    case "PHD_FEE":
      rows.push(["Fee type", d.fee_type && formatCategory(d.fee_type)], ["Department", d.department]);
      break;
    case "ADMISSION":
      rows.push(["Admission programme", d.course && programmeName(d.course)], ["Branch", d.branch], ["Reservation category", d.category]);
      break;
    case "AFFILIATION":
      rows.push(["Affiliation type", d.affiliation_type && formatCategory(d.affiliation_type)]);
      break;
    case "PGCP_COURSE": {
      const course = CERTIFICATE_COURSES.find(c => r.remarks?.startsWith(c.name));
      rows.push(["Course", course?.name]);
      break;
    }
    case "SPECIAL_SUPPLEMENTARY":
      rows.push(["Examination", "Special supplementary examination"], ["Fee for", r.payment_type && formatCategory(r.payment_type)]);
      break;
    case "PROGRAMME":
      rows.push(["Fee for", PARTNER_PROGRAMMES[r.course]?.fees[r.payment_type] || (r.payment_type && formatCategory(r.payment_type))]);
      break;
    default:
      rows.push(["Fee type", r.payment_type && formatCategory(r.payment_type)]);
  }
  rows.push(["Remarks", r.remarks || d.description]);
  return rows.filter(([, value]) => value);
}

// SBI reports "2026-12-10 16:02:59" in IST.
function formatBankDate(value) {
  const date = new Date(String(value).replace(" ", "T") + "+05:30");
  return Number.isNaN(date.getTime()) ? value : formatDate(date);
}
