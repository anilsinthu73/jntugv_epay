// Server-to-server access for University portals that collect fees through this payment portal.
// See docs/partner-integration.md (contract) and docs/partner-key-policy.md (key handling).
//
// Public-key cryptography (JOSE): no shared secrets.
//   - Every message is signed with the sender's private key   JWS  ES256 (ECDSA P-256 / SHA-256)
//   - and encrypted to the receiver's public key             JWE  ECDH-ES+A256KW / A256GCM
//   Requests:  Content-Type: application/jose, body = JWE( JWS( claims ) ), header X-Partner-Id
//   Status:    Authorization: Bearer JWS( claims )   (no body to encrypt)
//   Replies:   Content-Type: application/jose, body = JWE( JWS( { iss, aud, iat, exp, jti, status, data } ) )
//   Result:    return_url?result=JWE( JWS( ... ) ) through the student's browser
//   Claims sent by a partner: iss = partner ID, aud = "pay.jntugv.edu.in", iat, exp (at most 5 minutes later),
//   jti (unique, single use), htm = HTTP method, htu = path, data = the request fields.
//
// Keys (directory PARTNER_KEYS_DIR, default backend/keys; never in Git):
//   pay/sign.pem, pay/enc.pem                      this portal's private keys (PKCS#8, P-256)
//   pay/sign.next.pem, pay/enc.next.pem            optional, during a rotation
//   partners/<ID>/sign.pub.pem, enc.pub.pem        the partner's public keys (SPKI, P-256)
//   partners/<ID>/sign.next.pub.pem, enc.next.pub.pem   optional, during a rotation
// Key ID (kid) = RFC 7638 JWK thumbprint (SHA-256) of the public key. Files are re-read on every request,
// so adding, rotating or removing a key needs no restart. A partner without both public keys is switched off.
const fs = require("node:fs");
const path = require("node:path");
const { createHash, createPrivateKey, createPublicKey, randomUUID } = require("node:crypto");
const jose = require("jose");
const partnerSource = require("./partnerSource");
const { clientIp } = require("../middleware/rateLimit");

const AUDIENCE = "pay.jntugv.edu.in";
const MAX_SKEW_SECONDS = 300;
const MAX_LIFETIME_SECONDS = 300;
const RESULT_LIFETIME_SECONDS = 15 * 60;
const SIGN_ALG = "ES256";
const KEY_ALG = "ECDH-ES+A256KW";
const ENC = "A256GCM";

// Partner portals, what they may pay for, and where their students may be sent back to.
const PARTNERS = Object.freeze({
  EXAMS: {
    name: "Examination portal",
    returnOriginEnv: "PARTNER_EXAMS_RETURN_ORIGIN",
    defaultReturnOrigin: "https://exams.jntugv.edu.in",
    categories: ["CERTIFICATE"],
  },
  // CPDFCI admissions portal (Certificate Programme in Digital Forensics & Cyber Investigation).
  CPDFCI: {
    name: "CPDFCI admissions portal",
    returnOriginEnv: "PARTNER_CPDFCI_RETURN_ORIGIN",
    defaultReturnOrigin: "https://cpdfci.jntugv.edu.in",
    categories: ["PROGRAMME"],
  },
  // Special Supplementary Examinations application portal (exams.jntugv.edu.in/specialsupple).
  SPLSUPPLE: {
    name: "Special Supplementary Examinations portal",
    returnOriginEnv: "PARTNER_SPLSUPPLE_RETURN_ORIGIN",
    defaultReturnOrigin: "https://exams.jntugv.edu.in",
    categories: ["SPECIAL_SUPPLEMENTARY"],
  },
});

// Categories that only a partner portal may start; the public forms cannot.
const PARTNER_ONLY_CATEGORIES = Object.freeze(
  [...new Set(Object.values(PARTNERS).flatMap(p => p.categories))]
);

class PartnerAuthError extends Error {
  constructor(code, message, status = 401) {
    super(message);
    this.name = "PartnerAuthError";
    this.code = code;
    this.status = status;
  }
}

/* ------------------------------ keys ------------------------------ */

const keysDir = () => process.env.PARTNER_KEYS_DIR || path.join(__dirname, "../../keys");

/** RFC 7638 JWK thumbprint of an EC public key: the key ID used in JOSE headers. */
function keyId(publicKey) {
  const { crv, kty, x, y } = publicKey.export({ format: "jwk" });
  return createHash("sha256").update(JSON.stringify({ crv, kty, x, y })).digest("base64url");
}

// Parsed keys stay in memory. Each key file is looked at again at most every PARTNER_KEY_RECHECK_MS (default 5 s)
// and parsed again only when it changed, so a key installed or rotated on disk takes effect within seconds, no restart.
const keyCache = new Map(); // file -> { checkedAt, stamp, value }
const keyRecheckMs = () => {
  const n = Number(process.env.PARTNER_KEY_RECHECK_MS);
  return Number.isFinite(n) && n >= 0 ? n : 5000;
};

function readKey(file, isPrivate) {
  const now = Date.now();
  const hit = keyCache.get(file);
  if (hit && now - hit.checkedAt < keyRecheckMs()) return hit.value;
  let stamp = null;
  try { const s = fs.statSync(file); stamp = `${s.ino}:${s.size}:${s.mtimeMs}`; } catch { stamp = null; }
  if (hit && hit.stamp === stamp) { hit.checkedAt = now; return hit.value; }
  const value = stamp === null ? null : parseKey(file, isPrivate);
  keyCache.set(file, { checkedAt: now, stamp, value });
  return value;
}

function parseKey(file, isPrivate) {
  let pem;
  try { pem = fs.readFileSync(file, "utf8"); } catch { return null; }
  const key = isPrivate ? createPrivateKey(pem) : createPublicKey(pem);
  const pub = isPrivate ? createPublicKey(key) : key;
  if (pub.asymmetricKeyType !== "ec" || pub.asymmetricKeyDetails?.namedCurve !== "prime256v1") {
    throw new Error(`${path.basename(file)} must be an EC P-256 key`);
  }
  return { kid: keyId(pub), key, publicKey: pub };
}

// current first, then next (during a rotation)
function keySet(dir, use, isPrivate) {
  const suffix = isPrivate ? ".pem" : ".pub.pem";
  return [`${use}${suffix}`, `${use}.next${suffix}`]
    .map(name => readKey(path.join(dir, name), isPrivate))
    .filter(Boolean);
}

/** This portal's own key pairs. */
function payKeys() {
  const dir = path.join(keysDir(), "pay");
  return { sign: keySet(dir, "sign", true), enc: keySet(dir, "enc", true) };
}

/** This portal's public keys as a JWKS, for partners (GET /api/payment/partner/jwks.json). */
function publicJwks() {
  const { sign, enc } = payKeys();
  const jwk = (k, use) => ({ ...k.publicKey.export({ format: "jwk" }), kid: k.kid, use, alg: use === "sig" ? SIGN_ALG : KEY_ALG });
  return { keys: [...sign.map(k => jwk(k, "sig")), ...enc.map(k => jwk(k, "enc"))] };
}

/** Partner configuration with its public keys, or null if unknown or not configured. */
function partnerConfig(id) {
  const key = String(id || "").trim().toUpperCase();
  const partner = Object.hasOwn(PARTNERS, key) ? PARTNERS[key] : null;
  if (!partner) return null;
  const dir = path.join(keysDir(), "partners", key);
  const sign = keySet(dir, "sign", false);
  const enc = keySet(dir, "enc", false);
  if (!sign.length || !enc.length) return null; // no public keys: partner switched off
  const returnOrigin = (process.env[partner.returnOriginEnv] || partner.defaultReturnOrigin).replace(/\/+$/, "");
  return { id: key, ...partner, keys: { sign, enc }, returnOrigin };
}

/* ------------------------- incoming messages ------------------------- */

// Network allowlist (utils/partnerSource.js): in enforce mode a call from an address outside the partner's
// PARTNER_<ID>_ALLOWED_IPS is refused here, before any decryption or signature work.
function sourceCheck(partner, req) {
  const result = partnerSource.checkSource(partner.id, clientIp(req));
  if (result.refuse) throw new PartnerAuthError("PARTNER_SOURCE_IP", "Calls for this partner are not accepted from this network address.", 403);
  return result;
}

// jti values already used, kept until they could no longer pass the time checks.
const seen = new Map();
setInterval(() => {
  const now = Date.now();
  for (const [jti, expiry] of seen) if (expiry <= now) seen.delete(jti);
}, 60 * 1000).unref();

// Try the key named by kid; without a kid, each candidate in turn.
async function withKeys(candidates, kid, attempt) {
  const list = kid ? candidates.filter(k => k.kid === kid) : candidates;
  for (const k of list) {
    try { return { result: await attempt(k.key), kid: k.kid }; } catch { /* next key */ }
  }
  return null;
}

async function verifyClaims(partner, jws, { method, path: urlPath }, now) {
  const header = (() => { try { return jose.decodeProtectedHeader(jws); } catch { return {}; } })();
  if (header.alg !== SIGN_ALG) throw new PartnerAuthError("PARTNER_SIGNATURE", `Signature must use ${SIGN_ALG}.`);
  const verified = await withKeys(partner.keys.sign, header.kid, key => jose.compactVerify(jws, key, { algorithms: [SIGN_ALG] }));
  if (!verified) throw new PartnerAuthError("PARTNER_SIGNATURE", "Invalid signature.");

  let claims;
  try { claims = JSON.parse(new TextDecoder().decode(verified.result.payload)); } catch { claims = null; }
  if (!claims || typeof claims !== "object") throw new PartnerAuthError("PARTNER_CLAIMS", "Signed content is not a JSON object.");

  const nowSec = Math.floor(now / 1000);
  if (claims.iss !== partner.id) throw new PartnerAuthError("PARTNER_CLAIMS", "iss must be the partner ID.");
  if (claims.aud !== AUDIENCE) throw new PartnerAuthError("PARTNER_CLAIMS", `aud must be ${AUDIENCE}.`);
  if (!Number.isInteger(claims.iat) || !Number.isInteger(claims.exp) || Math.abs(nowSec - claims.iat) > MAX_SKEW_SECONDS
      || claims.exp < nowSec || claims.exp <= claims.iat || claims.exp - claims.iat > MAX_LIFETIME_SECONDS) {
    throw new PartnerAuthError("PARTNER_TIMESTAMP", "iat/exp missing, expired, or outside the allowed window.");
  }
  if (claims.htm !== method || claims.htu !== urlPath) throw new PartnerAuthError("PARTNER_CLAIMS", "htm/htu do not match this request.");
  if (typeof claims.jti !== "string" || !/^[A-Za-z0-9._:-]{16,128}$/.test(claims.jti)) {
    throw new PartnerAuthError("PARTNER_CLAIMS", "jti must be 16-128 characters (e.g. a UUID).");
  }
  const replayKey = `${partner.id}:${claims.jti}`;
  if (seen.has(replayKey)) throw new PartnerAuthError("PARTNER_REPLAY", "This request has already been used.");
  seen.set(replayKey, (claims.exp + MAX_SKEW_SECONDS) * 1000);
  return { claims, signKid: verified.kid };
}

/**
 * Open a partner's POST body: decrypt with this portal's private key, then verify the partner's signature
 * and claims. Returns { partner, data, signKid }.
 */
async function openPartnerRequest(req, now = Date.now()) {
  const partner = partnerConfig(req.get("X-Partner-Id"));
  if (!partner) throw new PartnerAuthError("PARTNER_UNKNOWN", "Unknown or unconfigured partner.");
  const source = sourceCheck(partner, req);
  const body = typeof req.body === "string" ? req.body.trim() : "";
  if (!req.is("application/jose") || !body) {
    throw new PartnerAuthError("PARTNER_ENCRYPTION_REQUIRED", "Send the request as Content-Type: application/jose (JWE).", 400);
  }
  let header;
  try { header = jose.decodeProtectedHeader(body); } catch { header = {}; }
  if (header.alg !== KEY_ALG || header.enc !== ENC) {
    throw new PartnerAuthError("PARTNER_DECRYPT", `Encrypt with alg ${KEY_ALG}, enc ${ENC}.`, 400);
  }
  const opened = await withKeys(payKeys().enc, header.kid, key => jose.compactDecrypt(body, key, { keyManagementAlgorithms: [KEY_ALG], contentEncryptionAlgorithms: [ENC] }));
  if (!opened) throw new PartnerAuthError("PARTNER_DECRYPT", "The request could not be decrypted with this portal's public key.", 400);

  const jws = new TextDecoder().decode(opened.result.plaintext);
  const { claims, signKid } = await verifyClaims(partner, jws, { method: req.method, path: req.originalUrl.split("?")[0] }, now);
  partnerSource.noteVerified(partner.id, clientIp(req), source.allowed);
  if (!claims.data || typeof claims.data !== "object" || Array.isArray(claims.data)) {
    throw new PartnerAuthError("PARTNER_CLAIMS", "data must be an object with the request fields.", 400);
  }
  return { partner, data: claims.data, signKid };
}

/** Verify a partner's `Authorization: Bearer <JWS>` (requests without a body). Returns { partner, signKid }. */
async function verifyPartnerToken(req, now = Date.now()) {
  const partner = partnerConfig(req.get("X-Partner-Id"));
  if (!partner) throw new PartnerAuthError("PARTNER_UNKNOWN", "Unknown or unconfigured partner.");
  const source = sourceCheck(partner, req);
  const match = /^Bearer\s+([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/.exec(req.get("Authorization") || "");
  if (!match) throw new PartnerAuthError("PARTNER_SIGNATURE", "Authorization: Bearer <JWS> is required.");
  const { signKid } = await verifyClaims(partner, match[1], { method: req.method, path: req.originalUrl.split("?")[0] }, now);
  partnerSource.noteVerified(partner.id, clientIp(req), source.allowed);
  return { partner, signKid };
}

/* ------------------------- outgoing messages ------------------------- */

/** Sign with this portal's current key and encrypt to the partner's current key. */
async function sealForPartner(partner, purpose, body, { lifetime = MAX_LIFETIME_SECONDS, now = Date.now() } = {}) {
  const [signer] = payKeys().sign;
  const [recipient] = partner.keys.enc;
  if (!signer) throw new Error("This portal's signing key (keys/pay/sign.pem) is missing.");
  const iat = Math.floor(now / 1000);
  const claims = { iss: AUDIENCE, aud: partner.id, iat, exp: iat + lifetime, jti: randomUUID(), purpose, ...body };
  const jws = await new jose.CompactSign(new TextEncoder().encode(JSON.stringify(claims)))
    .setProtectedHeader({ alg: SIGN_ALG, kid: signer.kid, typ: "JWT" })
    .sign(signer.key);
  return new jose.CompactEncrypt(new TextEncoder().encode(jws))
    .setProtectedHeader({ alg: KEY_ALG, enc: ENC, kid: recipient.kid, cty: "JWT" })
    .encrypt(recipient.publicKey);
}

/** The partner's return URL must be HTTPS on its registered origin, with no credentials. */
function allowedReturnUrl(partner, value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.origin === partner.returnOrigin && !url.username && !url.password
      ? url.href : null;
  } catch {
    return null;
  }
}

/**
 * Return URL with the verified result: `?result=<JWE>`. The browser cannot read or change it.
 * Decrypted and verified, it holds { purpose: "result", data: { merchantTxnId, partner_ref, status, amount, atrn,
 * payment_mode, paid_at, transaction_charge, gst_on_charge, total_charges, charges_paid_by, total_paid, settlement } }.
 * atrn = SBI ePay's transaction reference (ATRN), the number that verifies the payment with SBI ePay.
 */
function resultData(result) {
  return {
    merchantTxnId: result.merchantTxnId,
    partner_ref: result.partnerRef,
    status: result.status,
    amount: Number(result.amount).toFixed(2),
    atrn: result.atrn || "",
    // For the partner's own receipt: how it was paid, when, and SBI's transaction charge (with GST) on top of
    // the fee. amount stays the fee (what the University receives); total_paid is what the student paid in all.
    payment_mode: result.paymentMode || null,
    paid_at: result.paidAt || null,
    ...(result.charges || {}),
    settlement: result.settlement || null,
    ...(result.test ? { test: true } : {}), // a Rs.1-10 test payment: never mark a real application paid
  };
}

async function resultUrl(partner, returnUrl, result, now = Date.now()) {
  const url = new URL(returnUrl);
  url.searchParams.set("result", await sealForPartner(partner, "result", { data: resultData(result) }, { lifetime: RESULT_LIFETIME_SECONDS, now }));
  return url.href;
}

/**
 * The partner's server-to-server notification address (services/partnerNotify.js), from PARTNER_<ID>_NOTIFY_URL:
 * HTTPS only, no user name or password in it. null when not set or not valid: notifications are then off.
 */
function notifyUrl(partner, env = process.env) {
  const raw = partner && env[`PARTNER_${partner.id}_NOTIFY_URL`];
  if (!raw || !raw.trim()) return null;
  try {
    const url = new URL(raw.trim());
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

module.exports = {
  AUDIENCE,
  PARTNERS,
  PARTNER_ONLY_CATEGORIES,
  PartnerAuthError,
  partnerConfig,
  payKeys,
  publicJwks,
  keyId,
  openPartnerRequest,
  verifyPartnerToken,
  sealForPartner,
  allowedReturnUrl,
  resultUrl,
  resultData,
  notifyUrl,
  RESULT_LIFETIME_SECONDS,
};
