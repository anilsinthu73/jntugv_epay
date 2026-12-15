// Admin sign-in primitives: scrypt password hashes, TOTP (RFC 6238, authenticator apps) and
// AES-256-GCM encryption of the stored TOTP secrets. No external libraries.
const { scryptSync, randomBytes, timingSafeEqual, createHmac, createHash, createCipheriv, createDecipheriv, hkdfSync } = require("node:crypto");

// ---------- Passwords ----------
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = scryptSync(String(password), salt, 32, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString("base64")}$${hash.toString("base64")}`;
}

function verifyPassword(password, stored) {
  const parts = String(stored || "").split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, N, r, p, salt, hash] = parts;
  const expected = Buffer.from(hash, "base64");
  const actual = scryptSync(String(password), Buffer.from(salt, "base64"), expected.length,
    { N: Number(N), r: Number(r), p: Number(p), maxmem: 64 * 1024 * 1024 });
  return timingSafeEqual(actual, expected);
}

/** At least 12 characters with a letter and a digit. Returns an error message or null. */
function passwordProblem(password) {
  const value = String(password || "");
  if (value.length < 12) return "Password must have at least 12 characters.";
  if (!/[A-Za-z]/.test(value) || !/\d/.test(value)) return "Password must contain letters and digits.";
  return null;
}

// ---------- TOTP ----------
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const STEP_SECONDS = 30;

function base32Encode(buf) {
  let bits = 0, value = 0, out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

function base32Decode(text) {
  let bits = 0, value = 0;
  const out = [];
  for (const ch of String(text).toUpperCase().replace(/[\s=]/g, "")) {
    const idx = B32.indexOf(ch);
    if (idx < 0) throw new Error("Invalid base32");
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

const newTotpSecret = () => base32Encode(randomBytes(20));

function totpAt(secret, step) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac("sha1", base32Decode(secret)).update(counter).digest();
  const offset = mac[mac.length - 1] & 15;
  const code = (mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(code).padStart(6, "0");
}

/** Returns the matching time step (to refuse reuse) or null. Accepts one step of clock drift either way. */
function verifyTotp(secret, code, { now = Date.now(), lastStep = 0 } = {}) {
  if (!/^\d{6}$/.test(String(code || ""))) return null;
  const current = Math.floor(now / 1000 / STEP_SECONDS);
  for (const step of [current, current - 1, current + 1]) {
    if (step <= lastStep) continue;
    const expected = Buffer.from(totpAt(secret, step));
    if (timingSafeEqual(expected, Buffer.from(String(code)))) return step;
  }
  return null;
}

const otpauthUrl = (secret, username, issuer = "JNTUGV ePay Admin") =>
  `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(username)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;

// ---------- Secret storage ----------
// Key: ADMIN_SECRET_KEY if set (>= 32 bytes), else derived from RECEIPT_SIGNING_KEY (HKDF, separate purpose).
function storageKey(env = process.env) {
  const own = env.ADMIN_SECRET_KEY;
  if (own && Buffer.byteLength(own) >= 32) return createHash("sha256").update(own).digest();
  const base = env.RECEIPT_SIGNING_KEY;
  if (!base || Buffer.byteLength(base) < 32) throw new Error("ADMIN_SECRET_KEY or RECEIPT_SIGNING_KEY (>= 32 bytes) is required.");
  return Buffer.from(hkdfSync("sha256", base, "jntugv-epay", "admin-totp-secret", 32));
}

function sealSecret(plain) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", storageKey(), iv);
  const data = Buffer.concat([cipher.update(String(plain), "utf8"), cipher.final()]);
  return `v1.${iv.toString("base64url")}.${data.toString("base64url")}.${cipher.getAuthTag().toString("base64url")}`;
}

function openSecret(sealed) {
  const [v, iv, data, tag] = String(sealed || "").split(".");
  if (v !== "v1") throw new Error("Unknown secret format");
  const decipher = createDecipheriv("aes-256-gcm", storageKey(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}

// ---------- Session tokens ----------
const newSessionToken = () => randomBytes(32).toString("base64url");
const tokenHash = token => createHash("sha256").update(String(token)).digest("hex");

module.exports = {
  hashPassword, verifyPassword, passwordProblem,
  newTotpSecret, totpAt, verifyTotp, otpauthUrl, base32Encode, base32Decode, STEP_SECONDS,
  sealSecret, openSecret, newSessionToken, tokenHash,
};
