import React from "react";

export const formatINR = value =>
  Number(value).toLocaleString("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2 });

const hasAmount = value => value !== "" && value != null && Number(value) > 0;

// Button text that names the amount, so the payer sees it at the moment of tapping.
export const payLabel = amount => hasAmount(amount) ? `Pay ${formatINR(amount)} securely` : "Proceed to secure payment";

/**
 * Amount and selection shown directly above the consent box and pay button (mobile first:
 * on phones there is no side column, so this is the summary the payer actually sees).
 * rows: [[label, value], ...]; rows with an empty value are skipped.
 */
export function PaySummary({ amount, rows = [], note }) {
  const shown = rows.filter(([, value]) => value);
  return (
    <section className="pay-summary" aria-label="Payment summary" aria-live="polite">
      <div className="pay-summary-total">
        <span>Amount payable</span>
        <strong className="amount">{hasAmount(amount) ? formatINR(amount) : "—"}</strong>
      </div>
      {shown.length > 0 && (
        <dl>
          {shown.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
      )}
      {note && <p className="pay-summary-note">{note}</p>}
    </section>
  );
}

// "SPECIAL_SUPPLY" -> "Special Supply"
export const pretty = value => (value || "").replaceAll("_", " ").toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
