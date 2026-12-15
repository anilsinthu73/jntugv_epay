// Outgoing mail over SMTP (University Google Workspace: smtp.gmail.com, port 465, an app password).
//   SMTP_HOST, SMTP_PORT (465 = TLS, 587 = STARTTLS), SMTP_USER, SMTP_PASS, MAIL_FROM ("JNTU-GV ePay <noreply@…>")
// Without SMTP_HOST/SMTP_USER/SMTP_PASS mail is off: notices are recorded as SKIPPED and nothing is sent.
const nodemailer = require("nodemailer");
const logger = require("../utils/logger");

let transport = null;
let transportKey = "";

function config(env = process.env) {
  if (!env.SMTP_HOST || !env.SMTP_USER || !env.SMTP_PASS) return null;
  const port = Number(env.SMTP_PORT) || 465;
  return {
    host: env.SMTP_HOST, port, secure: port === 465, requireTLS: port !== 465,
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
    pool: true, maxConnections: 2, maxMessages: 100, rateDelta: 1000, rateLimit: 2, // at most 2 mails a second
    from: env.MAIL_FROM || `JNTU-GV ePay <${env.SMTP_USER}>`,
  };
}

const enabled = (env = process.env) => Boolean(config(env));

function getTransport() {
  const cfg = config();
  if (!cfg) return null;
  const key = `${cfg.host}:${cfg.port}:${cfg.auth.user}`;
  if (!transport || key !== transportKey) {
    if (transport) transport.close();
    const { from, ...options } = cfg;
    transport = nodemailer.createTransport(options);
    transportKey = key;
  }
  return transport;
}

/** Sends one mail. Returns "SENT", or throws. Returns "SKIPPED" when mail is not configured. */
async function send({ to, subject, text, html }) {
  const t = getTransport();
  if (!t) return "SKIPPED";
  await t.sendMail({ from: config().from, to, subject, text, html });
  return "SENT";
}

async function verify() {
  const t = getTransport();
  if (!t) return { enabled: false };
  try {
    await t.verify();
    return { enabled: true, ok: true, host: config().host };
  } catch (err) {
    logger.warn("mail.verify_failed", { errorName: err.name, errorCode: err.code });
    return { enabled: true, ok: false, host: config().host, error: err.code || err.name };
  }
}

module.exports = { send, verify, enabled, config };
