// Which public payment services are open, and private preview access for testing the closed ones.
//
// PUBLIC_SERVICES   comma-separated categories open to everyone, e.g. "ADMISSION,PHD_FEE". Empty = none.
//                   Degree certificates (CERTIFICATE) are not listed here: they are started only by the
//                   examination portal through the signed partner API, which is always on when configured.
// SERVICE_PREVIEW_KEY  at least 32 characters. Entering it on /preview gives that browser preview access
//                   (all services open) for 8 hours, so closed services can be tested with real payments.
const { createHmac, timingSafeEqual } = require("node:crypto");

// Public fee categories in the order the home page shows them.
const PUBLIC_CATEGORIES = Object.freeze(["ADMISSION", "PHD_FEE", "PGCP_COURSE", "AFFILIATION", "HOSTEL_FEE", "OTHER_FEE"]);

const PREVIEW_COOKIE = "epay_preview";
const PREVIEW_HOURS = 8;

function publicServices(env = process.env) {
  const wanted = String(env.PUBLIC_SERVICES || "").split(",").map(s => s.trim().toUpperCase()).filter(Boolean);
  return PUBLIC_CATEGORIES.filter(c => wanted.includes(c));
}

function previewKey(env = process.env) {
  const key = env.SERVICE_PREVIEW_KEY || "";
  return Buffer.byteLength(key) >= 32 ? key : null;
}

function signingKey() {
  const key = process.env.RECEIPT_SIGNING_KEY;
  if (!key || Buffer.byteLength(key) < 32) throw new Error("RECEIPT_SIGNING_KEY must contain at least 32 bytes.");
  return key;
}

const sign = exp => createHmac("sha256", signingKey()).update(`preview.${exp}`).digest("hex");

function sameText(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}

/** True when `candidate` is the configured preview key. */
function checkPreviewKey(candidate) {
  const key = previewKey();
  return Boolean(key) && typeof candidate === "string" && sameText(candidate, key);
}

function issuePreview(res, now = Date.now()) {
  const exp = Math.floor(now / 1000) + PREVIEW_HOURS * 3600;
  res.cookie(PREVIEW_COOKIE, `${exp}.${sign(exp)}`, {
    httpOnly: true, secure: true, sameSite: "lax", path: "/api", maxAge: PREVIEW_HOURS * 3600 * 1000,
  });
}

function clearPreview(res) {
  res.clearCookie(PREVIEW_COOKIE, { httpOnly: true, secure: true, sameSite: "lax", path: "/api" });
}

/** True when the request carries a valid, unexpired preview cookie (and preview is configured). */
function hasPreview(req, now = Date.now()) {
  if (!previewKey()) return false;
  const prefix = PREVIEW_COOKIE + "=";
  const value = (req.headers.cookie || "").split(";").map(v => v.trim()).find(v => v.startsWith(prefix))?.slice(prefix.length);
  const m = /^(\d{9,11})\.([a-f0-9]{64})$/.exec(value || "");
  return Boolean(m) && Number(m[1]) * 1000 > now && sameText(m[2], sign(m[1]));
}

/** Categories this request may pay for through the public forms. */
function openServices(req) {
  return hasPreview(req) ? [...PUBLIC_CATEGORIES] : publicServices();
}

module.exports = {
  PUBLIC_CATEGORIES, publicServices, openServices, hasPreview, checkPreviewKey, issuePreview, clearPreview, PREVIEW_HOURS,
};
