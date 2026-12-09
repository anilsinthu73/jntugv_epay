// Audit/debug log of every SBI hosted-form encryption and browser-return decryption.
//
// Written as JSON lines to backend/logs/sbi-crypto.log (git-ignored). Disable with SBI_CRYPTO_LOG=false.
// What is recorded: algorithm, key length and a SHA-256 fingerprint of the key (never the key),
// the plaintext request/response string with the payer name masked, the exact base64 ciphertext
// posted to / received from SBI, and a round-trip check. The ciphertext can be shared with SBI
// so they can decrypt it with their copy of the key and compare.
const fs = require("fs");
const path = require("path");
const { createHash } = require("crypto");
const { createLogger, format, transports } = require("winston");

const enabled = process.env.SBI_CRYPTO_LOG !== "false";
const LOG_DIR = path.resolve(__dirname, "../../logs");
const ALGORITHM = "AES-128-CBC (key = IV = first 16 chars of key string, base64 output)";

let fileLogger = null;
function log() {
  if (!fileLogger) {
    fs.mkdirSync(LOG_DIR, { recursive: true, mode: 0o750 });
    fileLogger = createLogger({
      level: "info",
      format: format.combine(format.timestamp(), format.json()),
      transports: [new transports.File({
        filename: path.join(LOG_DIR, "sbi-crypto.log"),
        maxsize: 10 * 1024 * 1024,
        maxFiles: 10,
        tailable: true,
      })],
    });
  }
  return fileLogger;
}

function keyInfo(key) {
  const k = String(key || "");
  return {
    keyLength: k.length,
    keyFingerprint: k ? createHash("sha256").update(k).digest("hex").slice(0, 12) : "MISSING",
  };
}

function maskName(value) {
  const v = String(value || "");
  if (!v || v === "NA") return v;
  return v.charAt(0) + "***";
}

// Mask the given pipe-separated field positions (payer name etc.).
function maskFields(plain, indexes) {
  const parts = String(plain || "").split("|");
  for (const i of indexes) if (parts[i] !== undefined) parts[i] = maskName(parts[i]);
  return parts.join("|");
}

// Request string field 5 is OtherDetails (payer name).
function logEncrypt({ merchantTxnId, field, plaintext, ciphertext, key, decryptFn, maskIndexes = [] }) {
  if (!enabled) return;
  let roundTripOk = false;
  try { roundTripOk = decryptFn(ciphertext, key) === plaintext; } catch { roundTripOk = false; }
  log().info("sbi.encrypt", {
    merchantTxnId,
    field,
    algorithm: ALGORITHM,
    ...keyInfo(key),
    plaintext: maskFields(plaintext, maskIndexes),
    plaintextFieldCount: String(plaintext).split("|").length,
    ciphertext,
    ciphertextLength: ciphertext.length,
    roundTripOk,
  });
}

function logDecrypt({ ciphertext, key, plaintext, parsed, error }) {
  if (!enabled) return;
  const entry = {
    algorithm: ALGORITHM,
    ...keyInfo(key),
    ciphertext: String(ciphertext || ""),
    ciphertextLength: String(ciphertext || "").length,
  };
  if (error) {
    log().warn("sbi.decrypt.failed", { ...entry, errorName: error.name, errorMessage: error.message });
    return;
  }
  const name = parsed && parsed.customerName;
  const masked = name ? String(plaintext).split("|").map(p => (p === name ? maskName(p) : p)).join("|") : plaintext;
  log().info("sbi.decrypt", {
    ...entry,
    plaintext: masked,
    plaintextFieldCount: String(plaintext).split("|").length,
    format: parsed && parsed.format,
    merchantTxnId: parsed && parsed.merchantTxnId,
    status: parsed && parsed.status,
    amount: parsed && parsed.amount,
    bankReferenceNumber: parsed && parsed.bankReferenceNumber,
  });
}

module.exports = { logEncrypt, logDecrypt };
