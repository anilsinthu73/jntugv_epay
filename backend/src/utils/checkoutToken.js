// Short-lived link that hands a student's browser from a partner portal to this portal's payment page.
// SBI accepts the hosted form only from pay.jntugv.edu.in, so partner orders are posted to SBI from here.
// Token: `${merchantTxnId}.${expiresAtSeconds}.${hmac}`, signed with RECEIPT_SIGNING_KEY.
const { createHmac, timingSafeEqual } = require("node:crypto");

const TTL_SECONDS = 15 * 60;

function key() {
  const value = process.env.RECEIPT_SIGNING_KEY;
  if (!value || Buffer.byteLength(value) < 32) throw new Error("RECEIPT_SIGNING_KEY must contain at least 32 bytes.");
  return value;
}

const sign = (id, exp) => createHmac("sha256", key()).update(`checkout.${id}.${exp}`).digest("hex");

function issueCheckoutToken(merchantTxnId, now = Date.now()) {
  const exp = Math.floor(now / 1000) + TTL_SECONDS;
  return { token: `${merchantTxnId}.${exp}.${sign(merchantTxnId, exp)}`, expiresAt: new Date(exp * 1000).toISOString() };
}

/** Returns { merchantTxnId } for a valid token, { expired: true } for an old one, or null. */
function readCheckoutToken(token, now = Date.now()) {
  const m = /^(JNTUGV[a-z0-9]{1,64})\.(\d{9,11})\.([a-f0-9]{64})$/i.exec(String(token || ""));
  if (!m) return null;
  const [, id, exp, mac] = m;
  const expected = sign(id, exp);
  if (!timingSafeEqual(Buffer.from(expected), Buffer.from(mac.toLowerCase()))) return null;
  if (Number(exp) * 1000 < now) return { expired: true, merchantTxnId: id };
  return { merchantTxnId: id };
}

module.exports = { issueCheckoutToken, readCheckoutToken, TTL_SECONDS };
