function livePaymentsEnabled(env = process.env) {
  return env.PAYMENTS_ENABLED === "true" && env.SBI_ENVIRONMENT === "LIVE";
}

// Merchant Encryption Key (MEK): SBI_ENCRYPTION_KEY, used directly for EncryptTrans,
// MultiAccountInstructionDtls, decrypting SBI's browser returns and the SDK status inquiry.
function hostedFormKey(env = process.env) {
  return env.SBI_ENCRYPTION_KEY?.trim() || "";
}

function validateProductionConfig(env = process.env) {
  const required = [
    "DB_HOST",
    "DB_USER",
    "DB_NAME",
    "SBI_MERCHANT_ID",
    "SBI_MERCHANT_KEY",
    "SBI_ENCRYPTION_KEY",
    "RECEIPT_SIGNING_KEY",
  ];
  const missing = required.filter((name) => !env[name]?.trim());
  if (missing.length)
    throw new Error("Missing production configuration: " + missing.join(", "));
  const key = hostedFormKey(env);
  if (Buffer.byteLength(key) < 16)
    throw new Error("SBI_ENCRYPTION_KEY must be at least 16 characters.");
  if (env.SBI_ENVIRONMENT !== "LIVE")
    throw new Error("SBI_ENVIRONMENT must be LIVE.");
  if (!["true", "false"].includes(env.PAYMENTS_ENABLED))
    throw new Error("PAYMENTS_ENABLED must be true or false.");
  if (Buffer.byteLength(env.RECEIPT_SIGNING_KEY) < 32)
    throw new Error("RECEIPT_SIGNING_KEY must contain at least 32 bytes.");
  for (const name of [
    "APP_BASE_URL",
    "API_URL",
    "SBI_PUSH_URL",
    "RETURN_URL",
  ]) {
    let url;
    try {
      url = new URL(env[name]);
    } catch {
      throw new Error(name + " must be a public HTTPS URL.");
    }
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      /^(localhost|127\.|\[?::1\]?)/i.test(url.hostname) ||
      /test|sandbox|sbiuat/i.test(url.hostname)
    ) {
      throw new Error(name + " must be a production HTTPS URL.");
    }
  }
}
module.exports = {
  hostedFormKey, livePaymentsEnabled, validateProductionConfig };
