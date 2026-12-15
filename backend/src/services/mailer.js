// Outgoing mail over SMTP (University Google Workspace: smtp.gmail.com, port 465, an app password).
//   SMTP_HOST, SMTP_PORT (465 = TLS, 587 = STARTTLS), SMTP_USER, SMTP_PASS, MAIL_FROM, SUPPORT_EMAIL
// All portal mail (sign-in codes, notices, maintenance) goes out from the support mailbox,
// support.epay@jntugv.edu.in, and replies go back to it. epay@jntugv.edu.in is the portal's own account.
// Without SMTP_HOST/SMTP_USER/SMTP_PASS mail is off: notices are recorded as SKIPPED and nothing is sent.
const nodemailer = require("nodemailer");
const logger = require("../utils/logger");

const BRAND = "JntugvEpay";
const SUPPORT_EMAIL = "support.epay@jntugv.edu.in";
const supportEmail = (env = process.env) => env.SUPPORT_EMAIL || SUPPORT_EMAIL;

let transport = null;
let transportKey = "";

function config(env = process.env) {
  if (!env.SMTP_HOST || !env.SMTP_USER || !env.SMTP_PASS) return null;
  const port = Number(env.SMTP_PORT) || 465;
  return {
    host: env.SMTP_HOST, port, secure: port === 465, requireTLS: port !== 465,
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
    pool: true, maxConnections: 2, maxMessages: 100, rateDelta: 1000, rateLimit: 2, // at most 2 mails a second
    from: env.MAIL_FROM || `${BRAND} <${env.SMTP_USER}>`,
    replyTo: supportEmail(env),
  };
}

const enabled = (env = process.env) => Boolean(config(env));

function getTransport() {
  const cfg = config();
  if (!cfg) return null;
  const key = `${cfg.host}:${cfg.port}:${cfg.auth.user}`;
  if (!transport || key !== transportKey) {
    if (transport) transport.close();
    const { from, replyTo, ...options } = cfg;
    transport = nodemailer.createTransport(options);
    transportKey = key;
  }
  return transport;
}

/** Sends one mail. Returns "SENT", or throws. Returns "SKIPPED" when mail is not configured. */
async function send({ to, subject, text, html }) {
  const t = getTransport();
  if (!t) return "SKIPPED";
  const { from, replyTo } = config();
  await t.sendMail({ from, replyTo, to, subject, text, html });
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

const escapeHtml = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

/** Signature for every portal mail: who sent it and where to write back. */
function footer(env = process.env) {
  const support = supportEmail(env);
  return {
    text: `${BRAND} - JNTU-GV e-Payment Portal\nhttps://pay.jntugv.edu.in\nSupport: ${support}`,
    html: `<p style="color:#55687a;font-size:12px">${BRAND} - JNTU-GV e-Payment Portal · <a href="https://pay.jntugv.edu.in">pay.jntugv.edu.in</a><br>Support: <a href="mailto:${support}">${support}</a></p>`,
  };
}

/** Closes the pooled connection (for scripts, so the process can exit). */
function close() {
  if (transport) transport.close();
  transport = null; transportKey = "";
}

module.exports = { send, verify, close, enabled, config, footer, escapeHtml, supportEmail, BRAND, SUPPORT_EMAIL };
