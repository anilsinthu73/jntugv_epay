// Server-to-server access for University portals that collect fees through this payment portal
// (exams.jntugv.edu.in for degree certificates; the CPDFCI admissions portal for its programme fees). See docs/partner-integration.md.
//
// Every partner request is signed with HMAC-SHA256 using a secret shared only between the two servers:
//   X-Partner-Id: EXAMS
//   X-Timestamp:  Unix time in seconds (must be within ±5 minutes of this server's clock)
//   X-Signature:  hex HMAC-SHA256(secret, `${timestamp}.${METHOD}.${path}.${rawBody}`)
// A signature is accepted once only; a replayed request is rejected.
const { createHmac, timingSafeEqual } = require("node:crypto");

const MAX_SKEW_SECONDS = 300;

// Partner portals, what they may pay for, and where their students may be sent back to.
const PARTNERS = Object.freeze({
  EXAMS: {
    name: "Examination portal",
    secretEnv: "PARTNER_EXAMS_SECRET",
    returnOriginEnv: "PARTNER_EXAMS_RETURN_ORIGIN",
    defaultReturnOrigin: "https://exams.jntugv.edu.in",
    categories: ["CERTIFICATE"],
  },
  // CPDFCI admissions portal (Certificate Programme in Digital Forensics & Cyber Investigation).
  CPDFCI: {
    name: "CPDFCI admissions portal",
    secretEnv: "PARTNER_CPDFCI_SECRET",
    returnOriginEnv: "PARTNER_CPDFCI_RETURN_ORIGIN",
    defaultReturnOrigin: "https://cpdfci.jntugv.edu.in",
    categories: ["PROGRAMME"],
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

function partnerConfig(id) {
  const key = String(id || "").trim().toUpperCase();
  const partner = Object.hasOwn(PARTNERS, key) ? PARTNERS[key] : null;
  if (!partner) return null;
  const secret = process.env[partner.secretEnv] || "";
  if (Buffer.byteLength(secret) < 32) return null; // not configured: partner switched off
  const returnOrigin = (process.env[partner.returnOriginEnv] || partner.defaultReturnOrigin).replace(/\/+$/, "");
  return { id: key, ...partner, secret, returnOrigin };
}

const hmac = (secret, message) => createHmac("sha256", secret).update(message).digest("hex");

function sameHex(a, b) {
  return /^[a-f0-9]{64}$/.test(a || "") && /^[a-f0-9]{64}$/.test(b || "") &&
    timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

function canonicalRequest(timestamp, method, path, rawBody) {
  return `${timestamp}.${String(method).toUpperCase()}.${path}.${rawBody || ""}`;
}

// Signatures already used, kept until they could no longer pass the timestamp check.
const seen = new Map();
setInterval(() => {
  const now = Date.now();
  for (const [signature, expiry] of seen) if (expiry <= now) seen.delete(signature);
}, 60 * 1000).unref();

/** Verify a signed partner request. Returns the partner config or throws PartnerAuthError. */
function verifyPartnerRequest(req, now = Date.now()) {
  const partner = partnerConfig(req.get("X-Partner-Id"));
  if (!partner) throw new PartnerAuthError("PARTNER_UNKNOWN", "Unknown or unconfigured partner.");

  const timestamp = req.get("X-Timestamp") || "";
  if (!/^\d{9,11}$/.test(timestamp) || Math.abs(now / 1000 - Number(timestamp)) > MAX_SKEW_SECONDS) {
    throw new PartnerAuthError("PARTNER_TIMESTAMP", "Request timestamp is missing or outside the allowed window.");
  }

  const signature = String(req.get("X-Signature") || "").toLowerCase();
  const path = req.originalUrl.split("?")[0];
  const raw = req.rawBody ? req.rawBody.toString("utf8") : "";
  const expected = hmac(partner.secret, canonicalRequest(timestamp, req.method, path, raw));
  if (!sameHex(signature, expected)) throw new PartnerAuthError("PARTNER_SIGNATURE", "Invalid request signature.");

  if (seen.has(signature)) throw new PartnerAuthError("PARTNER_REPLAY", "This signed request has already been used.");
  seen.set(signature, now + 2 * MAX_SKEW_SECONDS * 1000);
  return partner;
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
 * Signed result appended to the partner's return URL after SBI's verified response.
 * signature = hex HMAC-SHA256(secret, `${ts}.RESULT.${merchantTxnId}|${partner_ref}|${status}|${amount}|${atrn}`)
 * atrn = SBI ePay's transaction reference (ATRN), the number that verifies the payment with SBI ePay.
 */
function signedResultUrl(partner, returnUrl, result, now = Date.now()) {
  const params = {
    merchantTxnId: result.merchantTxnId,
    partner_ref: result.partnerRef,
    status: result.status,
    amount: Number(result.amount).toFixed(2),
    atrn: result.atrn || "",
    ts: String(Math.floor(now / 1000)),
  };
  const message = `${params.ts}.RESULT.${params.merchantTxnId}|${params.partner_ref}|${params.status}|${params.amount}|${params.atrn}`;
  const url = new URL(returnUrl);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  url.searchParams.set("signature", hmac(partner.secret, message));
  return url.href;
}

module.exports = {
  PARTNERS,
  PARTNER_ONLY_CATEGORIES,
  PartnerAuthError,
  partnerConfig,
  canonicalRequest,
  verifyPartnerRequest,
  allowedReturnUrl,
  signedResultUrl,
  hmac,
};
