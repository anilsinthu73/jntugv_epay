// Payment methods enabled for the University on SBI ePay, in the order students are pointed to them.
// Charges are SBI's (plus GST), as agreed with SBI; see transactionCharges in receiptFormat.js.
export const PAYMENT_METHODS = [
  { key: "UPI", name: "UPI", priority: 1, detail: "Any UPI app (Google Pay, PhonePe, Paytm, BHIM, ...)", charge: "From a bank account: no charge to you (the University pays SBI's ₹5 above ₹2,000). A RuPay credit card or credit line on UPI (for example CRED): 1.25% + GST, added to what you pay" },
  { key: "RUPAY_DC", name: "RuPay debit cards", priority: 2, detail: "Debit cards on the RuPay network", charge: "No charge" },
  { key: "CC", name: "Credit cards", priority: 3, detail: "All credit cards: Visa, Mastercard, RuPay and others", charge: "1.25% + GST, added to what you pay" },
  { key: "NB", name: "Net banking", priority: 4, detail: "Internet banking of SBI and other banks", charge: "₹15 (SBI) or ₹20 (other banks) + GST, added to what you pay" },
  { key: "NEFT", name: "NEFT / RTGS", priority: 5, detail: "Bank transfer; confirmed when the money reaches SBI", charge: "₹30 + GST, added to what you pay" },
];

export const METHODS_SHORT = "UPI, RuPay debit cards, credit cards or net banking";
