// SBI ePay transaction statuses and status descriptions, and what they mean for the portal.
// Source: SBI ePay double verification packets and SBI's clarification (Dec 2026):
//   "Payment In Clearing is a success transaction." Every description below comes with status SUCCESS.
// Policy: docs/payment-lifecycle-policy.md.

// SBI "Transaction Status" field -> portal payment status.
const STATUS_MAP = {
  SUCCESS: "SUCCESS", PAID: "SUCCESS",
  FAIL: "FAILED", FAILED: "FAILED",
  ABORT: "CANCELLED", ABORTED: "CANCELLED", CANCEL: "CANCELLED", CANCELLED: "CANCELLED", CANCELED: "CANCELLED",
  PENDING: "PENDING",
  // NEFT/RTGS: SBI has booked the transfer ("Transaction Booked") and waits for the money to arrive.
  BOOKED: "PENDING",
  // The student is still on SBI's page or the payment is being processed (e.g. a UPI request awaiting approval).
  INPROGRESS: "PENDING", IN_PROGRESS: "PENDING",
  REFUNDED: "REFUNDED",
};

/**
 * Clearance stages of a successful payment, in the order SBI moves through them. `done` = the money has been
 * settled to the University account (the order no longer needs watching).
 */
const SUCCESS_STAGES = [
  { key: "SUCCESSFUL", description: "Payment Successful", aliases: ["Payment Success"], label: "Payment successful", tone: "info", done: false,
    note: "SBI confirmed the payment; clearing has not started yet." },
  { key: "CLEARING", description: "Payment In Clearing", label: "In clearing", tone: "info", done: false,
    note: "Successful. Comes right after payment success; settlement to the University account is under way." },
  { key: "HOLD", description: "Transaction Hold", label: "On hold (risk check)", tone: "warn", done: false,
    note: "Successful, but SBI is holding it because of a high-risk check (RFC). Settlement waits until SBI releases it." },
  { key: "SIGHTED", description: "Payment Sighted", label: "Sighted in reconciliation", tone: "info", done: false,
    note: "Successful. SBI received the gateway's reconciliation file, the day after the transaction." },
  { key: "SETTLED", description: "Transaction Settled", label: "Settled", tone: "good", done: true,
    note: "Successful and settled." },
  { key: "PAID_OUT", description: "Transaction Paid Out", label: "Paid out", tone: "good", done: true,
    note: "Successful and paid out to the University account." },
];
// SBI words some stages differently in different replies (e.g. "Payment Success" and "Payment Successful").
const STAGE_BY_DESCRIPTION = new Map(SUCCESS_STAGES.flatMap(s => [s.description, ...(s.aliases || [])].map(d => [d.toLowerCase(), s])));
const STAGE_BY_KEY = new Map(SUCCESS_STAGES.map(s => [s.key, s]));
// Descriptions of settled money (Transaction Settled or Paid Out).
const SETTLED_DESCRIPTIONS = SUCCESS_STAGES.filter(s => s.done).map(s => s.description);
// Paid out to the University account: the last stage. The sweep and partner status calls keep asking SBI
// until a paid order reaches it ("Transaction Settled" still has the payout to come; 2 Jan 2027).
const PAID_OUT_DESCRIPTIONS = SUCCESS_STAGES.filter(s => s.key === "PAID_OUT").map(s => s.description);
// The three payout categories the panel and reports use, by stage key.
const PAYOUT_CATEGORIES = [
  { key: "PAID_OUT", label: "Paid out to University account", note: "SBI has processed the payout to the University's account." },
  { key: "AWAITING_PAYOUT", label: "Settled, awaiting payout", note: "SBI has settled the amount but not yet paid it out." },
  { key: "IN_PROCESS", label: "In process", note: "Successful; SBI's settlement is not complete (success, in clearing, sighted or on hold)." },
];
/** Payout category of a stage key (null for an order that is not SUCCESS). */
function payoutCategory(stageKey) {
  if (!stageKey) return null;
  return stageKey === "PAID_OUT" ? "PAID_OUT" : stageKey === "SETTLED" ? "AWAITING_PAYOUT" : "IN_PROCESS";
}

const norm = v => String(v ?? "").trim();

/** SBI status word -> portal status. Unknown words are treated as PENDING (never as paid). */
function mapBankStatus(status) {
  return STATUS_MAP[norm(status).toUpperCase()] || "PENDING";
}

const isKnownStatus = status => Object.hasOwn(STATUS_MAP, norm(status).toUpperCase());

/**
 * Clearance stage of a payment from its portal status and SBI's status description.
 * Only SUCCESS payments have a stage; an unknown SUCCESS description is shown as it is ("OTHER").
 */
function clearanceOf(status, description) {
  if (status !== "SUCCESS") return null;
  const text = norm(description);
  if (!text) return null;
  const stage = STAGE_BY_DESCRIPTION.get(text.toLowerCase());
  if (stage) return { key: stage.key, label: stage.label, tone: stage.tone, done: stage.done, note: stage.note, description: stage.description };
  return { key: "OTHER", label: text, tone: "muted", done: false, note: "A stage SBI has not described to us yet.", description: text };
}

module.exports = { STATUS_MAP, SUCCESS_STAGES, STAGE_BY_KEY, SETTLED_DESCRIPTIONS, PAID_OUT_DESCRIPTIONS, PAYOUT_CATEGORIES, payoutCategory,
  mapBankStatus, isKnownStatus, clearanceOf };
