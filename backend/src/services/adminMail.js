// Admin sign-in mails, sent from the support mailbox (see mailer.js) and recorded in mail_log
// with audience ADMIN. The mail log keeps the recipient and status only, never a code or password.
const db = require("../models");
const mailer = require("./mailer");
const logger = require("../utils/logger");

const istTime = d => new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) + " IST";
const panelUrl = () => `${(process.env.APP_BASE_URL || "https://pay.jntugv.edu.in").replace(/\/$/, "")}/admin`;

async function deliver(notice, to, { subject, text, html }) {
  let status = "SKIPPED", error = null;
  try { status = await mailer.send({ to, subject: `[${mailer.BRAND}] ${subject}`, text, html }); }
  catch (err) { status = "FAILED"; error = String(err.code || err.name).slice(0, 255); logger.warn("admin.mail_failed", { notice, errorCode: error }); }
  await db.MailLog.create({ notice, audience: "ADMIN", recipient: to, status, error });
  return status;
}

/** A simple mail of paragraphs, with the standard footer. */
function paragraphs(lines) {
  const foot = mailer.footer();
  return {
    text: `${lines.join("\n\n")}\n\n${foot.text}`,
    html: `<div style="font-family:Arial,sans-serif;max-width:560px;color:#14263a">${lines.map(l => `<p style="white-space:pre-line">${mailer.escapeHtml(l)}</p>`).join("")}${foot.html}</div>`,
  };
}

const ROLE_TEXT = { admin: "Administrator (full access)", viewer: "Viewer (look only)" };
const SCOPE_TEXT = { SPECIAL_SUPPLEMENTARY: "Special supplementary examination", CERTIFICATE: "Degree certificate", PROGRAMME: "CPDFCI programme" };
const scopeText = s => SCOPE_TEXT[s] || s.toLowerCase().replace(/_/g, " ");

/**
 * Account created or reset: the admin's name, account details, the temporary password and the
 * step-by-step procedure, including setting up the authenticator (OTP) app. The authenticator key itself
 * is never mailed: it is shown only on screen at the first sign-in, so this mail alone cannot open the panel
 * once setup is done.
 */
function oneTimePassword(user, password, until, { reset = false, requestedBy } = {}) {
  const e = mailer.escapeHtml;
  const name = user.display_name || user.username;
  const url = panelUrl();
  const details = [
    ["Name", name],
    ["Username", user.username],
    ["Role", user.payment_scope ? `View only: ${scopeText(user.payment_scope)} payments` : ROLE_TEXT[user.role] || user.role],
    ["Requested by", requestedBy || "Software Development Cell, JNTU-GV"],
    ["Sign-in page", url],
    ["Temporary password valid until", istTime(until)],
  ];
  const steps = [
    "Install Google Authenticator or Microsoft Authenticator on your phone (Play Store / App Store).",
    `Open ${url} on a computer.`,
    "Username: as above. Password: the temporary password in this mail. Leave \"Authenticator code\" EMPTY and click Sign in.",
    "A QR code appears. In the app tap + (Add account) > Scan a QR code, and scan it. The app now shows \"JntugvEpay Admin\" with a 6-digit code (OTP) that changes every 30 seconds. (Can't scan? Choose \"Enter a setup key\" and type the key shown under the QR code, time based.)",
    "Choose your own new password (at least 12 characters) and enter it twice.",
    "Enter the current 6-digit OTP from the app and click \"Finish setup and sign in\". You are signed in.",
    "From then on, sign in with your username, your own password and the current 6-digit OTP from the app.",
  ];
  const notes = [
    "The temporary password is only for this first set-up and stops working once set-up is finished or at the time above. If the set-up screen closes (after 15 minutes), sign in again with the same temporary password.",
    "Never share your password or OTP. JNTU-GV staff will never ask for them.",
    "Lost your phone or forgot your password? Write to the support mailbox to have the account reset.",
    "If you did not request this account, do not use the password and inform the support mailbox at once.",
  ];
  const lead = reset
    ? `Your JntugvEpay admin panel account has been reset. Your old password and authenticator entry no longer work; set them up again with the temporary password below.`
    : `An account has been created for you on the JntugvEpay admin panel (JNTU-GV e-Payment Portal).`;
  const foot = mailer.footer();
  const text = [
    `Dear ${name},`, lead,
    "ACCOUNT DETAILS\n" + details.map(([k, v]) => `${k}: ${v}`).join("\n"),
    `TEMPORARY PASSWORD (capital letters and digits; the dashes are part of it)\n${password}`,
    "HOW TO SIGN IN THE FIRST TIME (authenticator / OTP set-up)\n" + steps.map((s, i) => `${i + 1}. ${s}`).join("\n"),
    "PLEASE NOTE\n" + notes.map(n => `- ${n}`).join("\n"),
    foot.text,
  ].join("\n\n");
  const h2 = t => `<h3 style="font-size:15px;color:#0b2239;margin:22px 0 8px">${t}</h3>`;
  const html = `<div style="font-family:Arial,sans-serif;max-width:600px;color:#14263a;font-size:14px;line-height:1.5">
<p>Dear <strong>${e(name)}</strong>,</p><p>${e(lead)}</p>
${h2("Account details")}<table style="border-collapse:collapse">${details.map(([k, v]) => `<tr><td style="padding:3px 14px 3px 0;color:#55687a">${e(k)}</td><td style="padding:3px 0"><strong>${e(v)}</strong></td></tr>`).join("")}</table>
${h2("Temporary password")}<p style="font-family:Consolas,'Courier New',monospace;font-size:22px;letter-spacing:2px;background:#f1f5f9;border:1px solid #cbd5e1;padding:10px 14px;display:inline-block;margin:0">${e(password)}</p>
<p style="color:#55687a;font-size:12px;margin-top:4px">Capital letters and digits; the dashes are part of it.</p>
${h2("How to sign in the first time (authenticator / OTP set-up)")}<ol style="padding-left:20px">${steps.map(s => `<li style="margin-bottom:6px">${e(s)}</li>`).join("")}</ol>
${h2("Please note")}<ul style="padding-left:20px">${notes.map(n => `<li style="margin-bottom:4px">${e(n)}</li>`).join("")}</ul>
${foot.html}</div>`;
  return deliver(reset ? "admin-reset" : "admin-signin", user.email, {
    subject: reset ? `Admin panel account reset for ${name}` : `Admin panel account for ${name}`, text, html,
  });
}

/** Security notice after the authenticator was set up. Contains no secret. */
function setupCompleted(user, ip) {
  if (!user.email) return Promise.resolve("SKIPPED");
  return deliver("admin-setup", user.email, {
    subject: "Authenticator set up for your admin account",
    ...paragraphs([
      `Hello ${user.display_name || user.username},`,
      `Your admin panel account "${user.username}" now has a new password and authenticator (${istTime(new Date())}${ip ? `, from ${ip}` : ""}).`,
      "If this was not you, write to the support team at once so the account can be locked.",
    ]),
  });
}

module.exports = { oneTimePassword, setupCompleted };
