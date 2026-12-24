// Test payments for partner portals: a real SBI payment of Rs.1-10 instead of the actual fee, so a
// partner can test the whole flow cheaply. Off unless switched on per partner, with an end date:
//
//   PARTNER_TEST_PAYMENTS=SPLSUPPLE@2026-12-31,EXAMS@2026-12-20   (last day, India time; restart the backend)
//
// Optionally limited to named roll numbers per partner (a pilot): then a test payment for any other roll
// number is refused with 403 PARTNER_TEST_ROLL. Real payments (no test_payment) are never limited by it.
//
//   PARTNER_EXAMS_TEST_ROLLS=22VV5A1273, 22VV5A1274               (case-insensitive; unset = any roll number)
//
// The partner asks for it per request with "test_payment": true and an amount of 1-10. Every other field is
// still checked as in production. (Partners own their fee amounts, so no "real fee" is worked out here.) Test orders are marked
// "[TEST ...]" in their remarks, is_test = 1 in the payments table, and carry "test": true in the reply, the result and status checks, so a partner
// never marks a real application paid from one. Production requests (no test_payment) are unchanged.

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

/** The roll numbers a partner's test payments are limited to, upper-case, or null when not limited. */
function testRolls(partnerId, env = process.env) {
  const raw = env[`PARTNER_${partnerId}_TEST_ROLLS`];
  if (!raw || !raw.trim()) return null;
  return raw.split(/[\s,]+/).filter(Boolean).map(r => r.toUpperCase());
}
/** Whether this roll number may make a test payment for this partner. */
const testRollAllowed = (partnerId, roll, env = process.env) => {
  const rolls = testRolls(partnerId, env);
  return !rolls || rolls.includes(String(roll || "").trim().toUpperCase());
};

const validTestAmount = a => typeof a === "number" && Number.isFinite(a) && a >= TEST_MIN && a <= TEST_MAX && Math.round(a * 100) === a * 100;
const isTestOrder = remarks => String(remarks || "").startsWith(TEST_MARK);
/** Whether an order is a test payment: the is_test column, or the "[TEST ...]" remarks of older rows. */
const isTest = order => Boolean(order && (order.is_test === true || order.is_test === 1 || isTestOrder(order.remarks)));
/** The real fee a test order stood in for, from older remarks ("[TEST Rs.1 for fee Rs.250] ..."), or null. */
const testFeeOf = remarks => { const m = /^\[TEST Rs\.[\d.]+ for fee Rs\.([\d.]+)\]/.exec(String(remarks || "")); return m ? Number(m[1]) : null; };
const testRemarks = (amount, remarks) => `${TEST_MARK} Rs.${amount}] ${remarks || ""}`.trim().slice(0, 255);

module.exports = { testUntil, testRolls, testRollAllowed, validTestAmount, isTestOrder, isTest, testFeeOf, testRemarks, TEST_MIN, TEST_MAX };
