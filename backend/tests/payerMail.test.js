// Payment confirmation mail to the payer (services/payerMail.js).
jest.mock("../src/models", () => ({
  Payment: { findAll: jest.fn(), findOne: jest.fn() },
  PayerMail: { findAll: jest.fn(), bulkCreate: jest.fn() },
}));
const db = require("../src/models");
const payerMail = require("../src/services/payerMail");

const ENV = { PAYER_MAIL_SINCE: "2026-12-24T14:30:00Z", SMTP_HOST: "smtp.example.org", SMTP_USER: "support@example.org", SMTP_PASS: "x" };
const NOW = Date.parse("2026-12-25T06:00:00Z");
const order = (extra = {}) => ({
  merchantTxnId: "JNTUGVabc", status: "SUCCESS", amount: "650.00", payment_category: "CERTIFICATE", payment_type: "CERTIFICATE",
  student_name: "Test <Student>", student_roll: "22VV5A1273", email: "student@example.org", bankTxnId: "ATRN123",
  payment_mode: "UPI", remarks: "Certificate request 7810", is_test: 0, partner_id: "EXAMS", partner_ref: "7810",
  gateway_response: JSON.stringify({ transactionDate: "2026-12-25 11:05:09", serviceCharge: "0", gst: "0" }),
  updatedAt: new Date(NOW), ...extra,
});
const row = (extra = {}) => {
  const r = { merchantTxnId: "JNTUGVabc", status: "QUEUED", attempts: 0, ...extra };
  r.update = jest.fn(async v => Object.assign(r, v));
  return r;
};

beforeEach(() => {
  jest.clearAllMocks();
  db.Payment.findAll.mockResolvedValue([]);
  db.PayerMail.findAll.mockResolvedValue([]);
});

describe("switch", () => {
  test("on only with PAYER_MAIL_SINCE and SMTP", () => {
    expect(payerMail.enabled(ENV)).toBe(true);
    expect(payerMail.enabled({ ...ENV, PAYER_MAIL_SINCE: "" })).toBe(false);
    expect(payerMail.enabled({ ...ENV, PAYER_MAIL_SINCE: "soon" })).toBe(false);
    expect(payerMail.enabled({ PAYER_MAIL_SINCE: ENV.PAYER_MAIL_SINCE })).toBe(false);
  });

  test("addresses: one plain address only", () => {
    expect(payerMail.validEmail("a.b@example.org")).toBe(true);
    for (const bad of ["", null, "a@b", "a b@example.org", "a@example.org,b@example.org", "a@example.org\nBcc: x@y.org", "<a@example.org>"]) {
      expect(payerMail.validEmail(bad)).toBe(false);
    }
  });
});

describe("queueing", () => {
  test("paid orders since the switch-on time are queued once", async () => {
    db.Payment.findAll.mockResolvedValue([{ merchantTxnId: "JNTUGVabc" }, { merchantTxnId: "JNTUGVdef" }]);
    db.PayerMail.findAll.mockResolvedValueOnce([{ merchantTxnId: "JNTUGVabc" }]);
    expect(await payerMail.enqueue({ now: NOW, env: ENV })).toBe(1);
    expect(db.PayerMail.bulkCreate.mock.calls[0][0]).toEqual([{ merchantTxnId: "JNTUGVdef", status: "QUEUED", next_attempt_at: new Date(NOW) }]);
    const { where } = db.Payment.findAll.mock.calls[0][0];
    expect(where.status).toBe("SUCCESS");
    const from = Object.getOwnPropertySymbols(where.createdAt).map(s => where.createdAt[s])[0];
    expect(from).toEqual(new Date(ENV.PAYER_MAIL_SINCE)); // switch-on time is later than now - 10 days
  });

  test("never older than the maximum age", async () => {
    await payerMail.enqueue({ now: NOW, env: { ...ENV, PAYER_MAIL_SINCE: "2026-01-01T00:00:00Z" } });
    const { where } = db.Payment.findAll.mock.calls[0][0];
    const from = Object.getOwnPropertySymbols(where.createdAt).map(s => where.createdAt[s])[0];
    expect(from).toEqual(new Date(NOW - 10 * 86400000));
  });

  test("off: nothing is read", async () => {
    expect(await payerMail.enqueue({ now: NOW, env: {} })).toBe(0);
    expect(db.Payment.findAll).not.toHaveBeenCalled();
  });
});

describe("message", () => {
  test("payment details, escalation levels and no links that open anything", () => {
    const m = payerMail.buildMessage(order(), ENV);
    expect(m.subject).toBe("[JntugvEpay] Payment received: ₹650.00 for University certificate fee");
    for (const s of ["₹650.00", "22VV5A1273", "JNTUGVabc", "ATRN123", "UPI", "25 Dec 2026", "11:05", "IST",
      "Examination portal, reference 7810", "Certificate request 7810", "the Registrar, JNTU-GV", "support.epay@jntugv.edu.in"]) {
      expect(m.text).toContain(s);
    }
    expect(m.html).toContain("Test &lt;Student&gt;");
    expect(m.html).not.toContain("<Student>");
    expect(m.text).not.toMatch(/receipt|\/payment\/|token/i);
  });

  test("test payments are marked in the subject and body", () => {
    const m = payerMail.buildMessage(order({ is_test: 1, amount: "1.00", remarks: "[TEST Rs.1] Certificate request 7916" }), ENV);
    expect(m.subject).toBe("[JntugvEpay] [TEST] Payment received: ₹1.00 for University certificate fee");
    expect(m.text).toContain("TEST payment");
    expect(m.text).toContain("Certificate request 7916");
    expect(m.text).not.toContain("[TEST Rs.1]");
  });

  test("charges paid by the student are shown in the total; portal orders say keep the mail", () => {
    const m = payerMail.buildMessage(order({ partner_id: null, partner_ref: null, payment_mode: "NB", amount: "1000.00",
      gateway_response: JSON.stringify({ serviceCharge: "10", gst: "1.80" }) }), ENV);
    expect(m.text).toContain("₹1,011.80 (fee ₹1,000.00 + transaction charges ₹11.80 incl. GST)");
    expect(m.text).toContain("Keep this email as your proof of payment.");
    expect(m.text).not.toContain("Applied through");
  });
});

describe("delivery", () => {
  test("sent once to the order's address; the log has no address", async () => {
    db.Payment.findOne.mockResolvedValue(order());
    const send = jest.fn(async () => "SENT");
    const r = row();
    expect(await payerMail.deliver(r, { now: NOW, env: ENV, send })).toBe("sent");
    expect(send.mock.calls[0][0].to).toBe("student@example.org");
    expect(r.update).toHaveBeenCalledWith(expect.objectContaining({ status: "SENT", attempts: 1, sent_at: new Date(NOW) }));
  });

  test("no valid address, or no longer paid: skipped without sending", async () => {
    const send = jest.fn();
    db.Payment.findOne.mockResolvedValue(order({ email: "" }));
    expect(await payerMail.deliver(row(), { now: NOW, env: ENV, send })).toBe("skipped");
    db.Payment.findOne.mockResolvedValue(order({ status: "REFUNDED" }));
    const r = row();
    expect(await payerMail.deliver(r, { now: NOW, env: ENV, send })).toBe("skipped");
    expect(r.update).toHaveBeenCalledWith(expect.objectContaining({ status: "SKIPPED", reason: "not_success" }));
    expect(send).not.toHaveBeenCalled();
  });

  test("temporary errors retry after 5, 30 and 120 minutes, then fail", async () => {
    db.Payment.findOne.mockResolvedValue(order());
    const send = jest.fn(async () => { const e = new Error("timeout"); e.code = "ETIMEDOUT"; throw e; });
    const r = row();
    expect(await payerMail.deliver(r, { now: NOW, env: ENV, send })).toBe("retry");
    expect(r.next_attempt_at).toEqual(new Date(NOW + 5 * 60000));
    expect(await payerMail.deliver(r, { now: NOW, env: ENV, send })).toBe("retry");
    expect(r.next_attempt_at).toEqual(new Date(NOW + 30 * 60000));
    expect(await payerMail.deliver(r, { now: NOW, env: ENV, send })).toBe("retry");
    expect(r.next_attempt_at).toEqual(new Date(NOW + 120 * 60000));
    expect(await payerMail.deliver(r, { now: NOW, env: ENV, send })).toBe("failed");
    expect(r).toMatchObject({ status: "FAILED", reason: "retries", attempts: 4, next_attempt_at: null });
  });

  test("an address the mail server refuses fails at once", async () => {
    db.Payment.findOne.mockResolvedValue(order());
    const send = jest.fn(async () => { const e = new Error("no such user"); e.code = "EENVELOPE"; e.responseCode = 550; throw e; });
    const r = row();
    expect(await payerMail.deliver(r, { now: NOW, env: ENV, send })).toBe("failed");
    expect(r).toMatchObject({ status: "FAILED", reason: "rejected", last_error: "EENVELOPE 550" });
  });
});
