// SBI hosted forms use the bank-assigned settlement code, not the deposit account number.
function settlementKey(category, course = "") {
  // Only B.Pharm uses the pharmacy settlement accounts (catalog code BPHARM; older orders stored "B.Pharmacy").
  const pharmacy = ["BPHARM", "BPHARMACY"].includes(String(course).toUpperCase().replace(/[.\s-]/g, ""));
  if (category === "ADMISSION") return pharmacy ? "BPHARM_ADMISSIONS" : "ADMISSIONS";
  if (category === "PHD_FEE") return "RESEARCH";
  if (category === "CERTIFICATE") return "EXAMS"; // degree certificates settle to the Examination account
  if (category === "SPECIAL_SUPPLEMENTARY") return "EXAMS"; // examination fees: Examination account
  if (category === "PGCP_COURSE") return "PGCP";
  if (category === "HOSTEL_FEE") return "HOSTELS";
  if (category === "AFFILIATION") return "AFFILIATION";
  if (category === "OTHER_FEE") return "OTHER";
  // Partner programmes settle to their own account, e.g. SBI_SETTLEMENT_CPDFCI.
  if (category === "PROGRAMME" && /^[A-Z0-9]{2,20}$/.test(String(course))) return String(course);
  throw new Error("Unsupported payment category");
}

function feeInstruction(data) {
  const key = settlementKey(data.payment_category, data.course);
  const code = key && process.env[`SBI_SETTLEMENT_${key}`]?.trim();
  if (key && (!code || /[|^\r\n]/.test(code))) {
    const error = new Error("Settlement for this fee has not been configured.");
    error.code = "FEE_SETTLEMENT_UNAVAILABLE";
    throw error;
  }
  // SBI MultiAccountInstructionDtls format: amount|INR|settlementCode (e.g. 50|INR|<code>)
  return key ? `${data.amount}|INR|${code}` : null;
}

module.exports = { feeInstruction };
