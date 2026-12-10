// Labels and formatting for the payment receipt (pages/VerifiedReceipt.jsx).

// SBI ePay "Pay Mode" codes, as returned in the double-verification packet.
export const PAY_MODES = {
  UPI: ["UPI", "Unified Payments Interface"],
  NB: ["Net Banking", "Internet banking"],
  DC: ["Debit Card", "Debit card"],
  DB: ["Debit Card", "Debit card"],
  DB_CARD: ["Debit Card", "Debit card"],
  CC: ["Credit Card", "Credit card"],
  CR_CARD: ["Credit Card", "Credit card"],
  CARD: ["Card", "Debit / credit card"],
  NEFT: ["NEFT", "National Electronic Funds Transfer"],
  RTGS: ["RTGS", "Real Time Gross Settlement"],
  IMPS: ["IMPS", "Immediate Payment Service"],
  NEFT_RTGS: ["NEFT / RTGS", "Bank transfer"],
  BQR: ["Bharat QR", "QR code payment"],
  WALLET: ["Wallet", "Prepaid wallet"],
  PP: ["Wallet", "Prepaid wallet"],
  EMI: ["Card EMI", "EMI on card"],
};

export function payModeLabel(code) {
  if (!code) return null;
  const key = String(code).trim().toUpperCase();
  const [name, description] = PAY_MODES[key] || [key, null];
  return { code: key, name, description };
}

// IFSC bank prefixes SBI reports as "Bank Code".
const BANKS = {
  SBIN: "State Bank of India", HDFC: "HDFC Bank", ICIC: "ICICI Bank", UTIB: "Axis Bank", KKBK: "Kotak Mahindra Bank",
  PUNB: "Punjab National Bank", BARB: "Bank of Baroda", CNRB: "Canara Bank", UBIN: "Union Bank of India",
  IDIB: "Indian Bank", IOBA: "Indian Overseas Bank", BKID: "Bank of India", MAHB: "Bank of Maharashtra",
  CBIN: "Central Bank of India", UCBA: "UCO Bank", PSIB: "Punjab & Sind Bank", YESB: "Yes Bank",
  INDB: "IndusInd Bank", FDRL: "Federal Bank", IDFB: "IDFC FIRST Bank", APGB: "Andhra Pradesh Grameena Vikas Bank",
};
export const bankName = code => (code ? (BANKS[String(code).toUpperCase()] ? `${BANKS[String(code).toUpperCase()]} (${code})` : code) : null);

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve",
  "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
const below100 = n => (n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? " " + ONES[n % 10] : ""}`);
const below1000 = n => [n >= 100 ? `${ONES[Math.floor(n / 100)]} Hundred` : "", n % 100 ? below100(n % 100) : ""].filter(Boolean).join(" ");

function integerWords(n) {
  if (n === 0) return "Zero";
  const parts = [];
  for (const [size, name] of [[1e7, "Crore"], [1e5, "Lakh"], [1e3, "Thousand"]]) {
    if (n >= size) { parts.push(`${integerWords(Math.floor(n / size))} ${name}`); n %= size; }
  }
  if (n) parts.push(below1000(n));
  return parts.join(" ");
}

/** Indian-system amount in words, e.g. 650 → "Rupees Six Hundred Fifty Only". */
export function amountInWords(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) return "—";
  const rupees = Math.floor(amount);
  const paise = Math.round((amount - rupees) * 100);
  return `Rupees ${integerWords(rupees)}${paise ? ` and ${below100(paise)} Paise` : ""} Only`;
}

export const formatINR = value => (value === null || value === undefined || value === "" || Number.isNaN(Number(value)))
  ? "—" : "₹" + Number(value).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Show only the last four digits of a phone number, e.g. "******2055". */
export function maskMobile(value) {
  const digits = String(value || "").replace(/\D/g, "");
  if (!digits) return null;
  return digits.length <= 4 ? "*".repeat(digits.length) : "*".repeat(digits.length - 4) + digits.slice(-4);
}

/*
 * Who bears SBI ePay's transaction charges (University fee schedule agreed with SBI):
 *   Internet banking ₹15 (SBI) / ₹20 (other banks) ............ Student
 *   UPI, regular or PPI: nil up to ₹2,000, ₹5 above .......... University
 *   RuPay credit card or credit line on UPI: 1.25% ............ Student
 *   RuPay debit card: nil ..................................... N.A.
 *   Credit / prepaid card (Visa, Mastercard, RuPay): 1.25% ... Student
 *   SBI branch ₹100, NEFT ₹30 .................................. Student
 * All charges are plus GST. SBI reports them as "fee^GST" in the verification packet.
 */
export function transactionCharges({ payMode, serviceCharge, gst, amount }) {
  const fee = Number(serviceCharge) || 0;
  const tax = Number(gst) || 0;
  const total = Math.round((fee + tax) * 100) / 100;
  if (!total) return { total: 0, fee, tax, bearer: null, totalPaid: Number(amount) };
  const mode = String(payMode || "").toUpperCase();
  // On UPI only the flat ₹5 (regular / PPI above ₹2,000) is the University's; percentage charges
  // (RuPay credit card or credit line on UPI) are the student's.
  const bearer = mode === "UPI" && fee === 5 ? "University" : "Student";
  return { total, fee, tax, bearer, totalPaid: bearer === "Student" ? Number(amount) + total : Number(amount) };
}
