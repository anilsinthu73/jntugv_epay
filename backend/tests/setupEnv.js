// Keep unit tests from writing to the production SBI crypto log.
process.env.SBI_CRYPTO_LOG = "false";
// Tests swap key files within milliseconds: look at them on every request (the server re-checks every 5 s).
if (process.env.PARTNER_KEY_RECHECK_MS === undefined) process.env.PARTNER_KEY_RECHECK_MS = "0";
