// Test payments for partner portals: a real SBI payment of Rs.1-10 instead of the actual fee, so a
// partner can test the whole flow cheaply. Off unless switched on per partner, with an end date:
//
//   PARTNER_TEST_PAYMENTS=SPLSUPPLE@2026-12-31,EXAMS@2026-12-20   (last day, India time; restart the backend)
//
// The partner asks for it per request with "test_payment": true and an amount of 1-10. Every other field is
// still checked against the production rules (the real fee is computed and recorded). Test orders are marked
// "[TEST ...]" in their remarks, is_test = 1 in the payments table, and carry "test": true in the reply, the result and status checks, so a partner
// never marks a real application paid from one. Production requests (no test_payment) are unchanged.
const { CERTIFICATE_FEES, PROGRAMME_FEES, SPECIAL_SUPPLY_FEE } = require("../validators/paymentValidator");

const TEST_MIN = 1;
const TEST_MAX = 10;
const TEST_MARK = "[TEST";

/** Last moment test payments are allowed for this partner, or null when off. */
function testUntil(partnerId, env = process.env, now = Date.now()) {
  for (const entry of String(env.PARTNER_TEST_PAYMENTS || "").split(",")) {
    const [id, day] = entry.trim().split("@");
    if (!id || id.toUpperCase() !== partnerId || !/^\d{4}-\d{2}-\d{2}$/.test(day || "")) continue;
    const until = new Date(`${day}T23:59:59.999+05:30`);
    return until.getTime() >= now ? until : null;
  }
  return null;
}

/** The fee the production rules require for these fields, or null if it cannot be worked out. */
function productionFee(f) {
  switch (f.payment_category) {
    case "CERTIFICATE": return CERTIFICATE_FEES[f.payment_subtype] ?? null;
    case "PROGRAMME": return PROGRAMME_FEES[f.course]?.fees?.[f.payment_subtype]?.amount ?? null;
    case "SPECIAL_SUPPLEMENTARY": return Number.isInteger(f.subject_count) ? SPECIAL_SUPPLY_FEE * f.subject_count : null;
    default: return null;
  }
}

const validTestAmount = a => typeof a === "number" && Number.isFinite(a) && a >= TEST_MIN && a <= TEST_MAX && Math.round(a * 100) === a * 100;
const isTestOrder = remarks => String(remarks || "").startsWith(TEST_MARK);
/** Whether an order is a test payment: the is_test column, or the "[TEST ...]" remarks of older rows. */
const isTest = order => Boolean(order && (order.is_test === true || order.is_test === 1 || isTestOrder(order.remarks)));
/** The real fee a test order stood in for, from its remarks ("[TEST Rs.1 for fee Rs.250] ..."), or null. */
const testFeeOf = remarks => { const m = /^\[TEST Rs\.[\d.]+ for fee Rs\.([\d.]+)\]/.exec(String(remarks || "")); return m ? Number(m[1]) : null; };
const testRemarks = (amount, fee, remarks) => `${TEST_MARK} Rs.${amount} for fee Rs.${fee}] ${remarks || ""}`.trim().slice(0, 255);

module.exports = { testUntil, productionFee, validTestAmount, isTestOrder, isTest, testFeeOf, testRemarks, TEST_MIN, TEST_MAX };
