// SBI ePay transaction charges of a verified payment, as SBI reported them in the double verification
// ("Total Fee GST" = "fee^GST", stored in payments.gateway_response). Same rule as the e-receipt
// (frontend/src/config/receiptFormat.js, transactionCharges):
//   - plain UPI up to Rs.2,000 and RuPay debit card: nil;
//   - UPI flat Rs.5 above Rs.2,000: borne by the University (not collected from the student);
//   - everything else SBI charges (net banking, cards, RuPay credit card / credit line on UPI at 1.25%, ...):
//     paid by the student on top of the fee.
// Amounts are strings with 2 decimals, like `amount` in the partner messages.

const { clearanceOf, payoutCategory } = require("./sbiStatus");

const money = n => (Math.round(Number(n) * 100) / 100).toFixed(2);

function bankDetails(gatewayResponse) {
  try { return JSON.parse(gatewayResponse || "null") || {}; } catch { return {}; }
}

/** Charges of an order ({ amount, payment_mode, gateway_response }). */
function paymentCharges(order) {
  const bank = bankDetails(order.gateway_response);
  const fee = Number(bank.serviceCharge) || 0;
  const tax = Number(bank.gst) || 0;
  const total = Math.round((fee + tax) * 100) / 100;
  const mode = String(order.payment_mode || bank.payMode || "").toUpperCase();
  const paidBy = !total ? null : mode === "UPI" && fee === 5 ? "UNIVERSITY" : "STUDENT";
  return {
    transaction_charge: money(fee),
    gst_on_charge: money(tax),
    total_charges: money(total),
    charges_paid_by: paidBy, // STUDENT, UNIVERSITY, or null when there is no charge
    total_paid: money(Number(order.amount) + (paidBy === "STUDENT" ? total : 0)), // what the student paid in all
  };
}

/** SBI's transaction date of the payment ("YYYY-MM-DD HH:mm:ss", India time), when known. */
function paidAt(order) {
  const value = bankDetails(order.gateway_response).transactionDate;
  return value && value !== "NA" ? String(value) : null;
}

/**
 * Whether SBI has settled a paid order to the University's account, from SBI's last status description.
 * Only SUCCESS orders have one (null otherwise). Partners confirm the application on status SUCCESS;
 * this is for their records and reconciliation, never a condition for confirming it.
 */
function settlementOf(order) {
  if (order.status !== "SUCCESS") return null;
  const bank = bankDetails(order.gateway_response);
  const stage = clearanceOf(order.status, bank.statusDescription);
  return {
    settled: Boolean(stage?.done),
    paid_out: stage?.key === "PAID_OUT", // true only once SBI has paid it out to the University account
    category: payoutCategory(stage?.key || "OTHER"), // PAID_OUT, AWAITING_PAYOUT or IN_PROCESS
    stage: stage?.key || null,          // SUCCESSFUL, CLEARING, HOLD, SIGHTED, SETTLED, PAID_OUT or OTHER
    label: stage?.label || null,
    bank_description: stage?.description || null, // SBI's own words
    last_checked_at: bank.verifiedAt || null,     // when the portal last asked SBI
  };
}

module.exports = { paymentCharges, paidAt, settlementOf };
