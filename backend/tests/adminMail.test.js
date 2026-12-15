jest.mock("../src/models", () => ({ MailLog: { create: jest.fn(async () => ({})) } }));
jest.mock("../src/services/mailer", () => {
  const real = jest.requireActual("../src/services/mailer");
  return { ...real, send: jest.fn(async () => "SENT") };
});
const mailer = require("../src/services/mailer");
const db = require("../src/models");
const adminMail = require("../src/services/adminMail");

const user = { username: "epay@jntugv.edu.in", display_name: "Dr. A <Admin>", role: "admin", email: "epay@jntugv.edu.in" };
const until = new Date("2026-12-18T12:00:00Z");

test("account mail carries the admin's name, details, temporary password and the OTP procedure", async () => {
  await adminMail.oneTimePassword(user, "ACDE-FGHJ-KMNP-QRTU", until, { requestedBy: "Registrar" });
  const m = mailer.send.mock.calls[0][0];
  expect(m.to).toBe("epay@jntugv.edu.in");
  expect(m.subject).toBe("[JntugvEpay] Admin panel account for Dr. A <Admin>");
  for (const s of ["Dear Dr. A <Admin>,", "Username: epay@jntugv.edu.in", "Role: Administrator (full access)", "Requested by: Registrar",
    "ACDE-FGHJ-KMNP-QRTU", "18 Dec 2026, 5:30 pm IST", "Leave \"Authenticator code\" EMPTY", "6-digit code (OTP)", "Support: support.epay@jntugv.edu.in"])
    expect(m.text).toContain(s);
  expect(m.html).toContain("Dr. A &lt;Admin&gt;");
  expect(m.html).not.toContain("<Admin>");
  expect(m.html).toContain("<ol");
  expect(db.MailLog.create).toHaveBeenCalledWith(expect.objectContaining({ notice: "admin-signin", audience: "ADMIN", status: "SENT" }));
  expect(JSON.stringify(db.MailLog.create.mock.calls)).not.toContain("ACDE-FGHJ");
});

test("reset mail says the account was reset; the authenticator key is never mailed", async () => {
  mailer.send.mockClear();
  await adminMail.oneTimePassword({ ...user, display_name: null }, "ACDE-FGHJ-KMNP-QRTU", until, { reset: true });
  const m = mailer.send.mock.calls[0][0];
  expect(m.subject).toBe("[JntugvEpay] Admin panel account reset for epay@jntugv.edu.in");
  expect(m.text).toContain("has been reset");
  expect(m.text).toContain("Requested by: Software Development Cell, JNTU-GV");
  expect(m.text).not.toMatch(/secret=|otpauth:/);
});
