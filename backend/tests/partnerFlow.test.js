// Partner portal flow (exams.jntugv.edu.in → this portal → SBI → back to the partner), end to end through the routes.
process.env.RECEIPT_SIGNING_KEY = "unit-test-key-with-at-least-32-bytes";
process.env.PARTNER_EXAMS_SECRET = "partner-test-secret-with-at-least-32-bytes";
process.env.PARTNER_EXAMS_RETURN_ORIGIN = "https://exams.example.org";
process.env.PARTNER_CPDFCI_SECRET = "cpdfci-test-secret-with-at-least-32-bytes";
process.env.PARTNER_CPDFCI_RETURN_ORIGIN = "https://cpdfci.example.org";
process.env.APP_BASE_URL = "https://pay.example.org";
process.env.PAYMENTS_ENABLED = "true";
process.env.SBI_ENVIRONMENT = "LIVE";

jest.mock("../src/services/paymentService", () => ({
  initiate: jest.fn(),
  initiatePartner: jest.fn(),
  checkout: jest.fn(),
  getPartnerOrder: jest.fn(),
  verifyTransactionWithBank: jest.fn(),
  callback: jest.fn(),
}));

const express = require("express");
const bodyParser = require("body-parser");
const request = require("supertest");
const service = require("../src/services/paymentService");
const routes = require("../src/routes/payments");
const { hmac, canonicalRequest } = require("../src/utils/partnerAuth");
const { issueCheckoutToken } = require("../src/utils/checkoutToken");
const { CERTIFICATE_FEES, PROGRAMME_FEES } = require("../src/validators/paymentValidator");

const app = express();
app.use(bodyParser.json({ verify: (req, res, buf) => { req.rawBody = buf; } }));
app.use(bodyParser.urlencoded({ extended: false }));
app.use("/api/payment", routes);

const SECRET = process.env.PARTNER_EXAMS_SECRET;
const ORDER = "JNTUGV0123456789abcdef01234567";
const certificateRequest = (extra = {}) => ({
  student_roll: "20VV1A0501", student_name: "Test Student", email: "s@example.org", mobile: "9876543210",
  course: "BTECH", payment_category: "CERTIFICATE", payment_type: "CERTIFICATE",
  payment_subtype: "PC", amount: CERTIFICATE_FEES.PC,
  partner_ref: "EXM-2026-000123", return_url: "https://exams.example.org/payment/result", ...extra,
});

let clock = Math.floor(Date.now() / 1000);
function signed(method, path, body, { secret = SECRET, ts = String(clock++), partner = "EXAMS" } = {}) {
  const raw = body === undefined ? "" : JSON.stringify(body);
  const req = request(app)[method.toLowerCase()](path)
    .set("X-Partner-Id", partner)
    .set("X-Timestamp", ts)
    .set("X-Signature", hmac(secret, canonicalRequest(ts, method, path, raw)));
  return raw ? req.set("Content-Type", "application/json").send(raw) : req;
}

beforeEach(() => {
  jest.resetAllMocks();
  service.verifyTransactionWithBank.mockResolvedValue(null);
});

describe("partner initiate", () => {
  test("a signed certificate request creates an order and returns a checkout link on this portal", async () => {
    service.initiatePartner.mockResolvedValue({ merchantTxnId: ORDER });
    const res = await signed("POST", "/api/payment/initiate", certificateRequest());
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ merchantTxnId: ORDER, partner_ref: "EXM-2026-000123", amount: "250.00" });
    expect(res.body.checkout_url).toMatch(new RegExp(`^https://pay\\.example\\.org/pay/${ORDER}\\.\\d+\\.[a-f0-9]{64}$`));
    expect(res.body).not.toHaveProperty("fields");
    const [data, partner] = service.initiatePartner.mock.calls[0];
    expect(data.payment_category).toBe("CERTIFICATE");
    expect(partner).toEqual({ id: "EXAMS", ref: "EXM-2026-000123", returnUrl: "https://exams.example.org/payment/result" });
  });

  test.each([
    ["wrong secret", { secret: "another-secret-that-is-also-32-bytes-long" }],
    ["old timestamp", { ts: String(Math.floor(Date.now() / 1000) - 3600) }],
    ["unknown partner", { partner: "HOSTEL" }],
  ])("rejects a request with a %s", async (_, opts) => {
    const res = await signed("POST", "/api/payment/initiate", certificateRequest(), opts);
    expect(res.status).toBe(401);
    expect(service.initiatePartner).not.toHaveBeenCalled();
  });

  test("rejects a body changed after signing", async () => {
    const ts = String(clock++);
    const raw = JSON.stringify(certificateRequest());
    const res = await request(app).post("/api/payment/initiate")
      .set("X-Partner-Id", "EXAMS").set("X-Timestamp", ts)
      .set("X-Signature", hmac(SECRET, canonicalRequest(ts, "POST", "/api/payment/initiate", raw)))
      .set("Content-Type", "application/json").send(raw.replace('"amount":250', '"amount":1'));
    expect(res.status).toBe(401);
    expect(res.body.code).toBe("PARTNER_SIGNATURE");
  });

  test("rejects the same signed request twice", async () => {
    service.initiatePartner.mockResolvedValue({ merchantTxnId: ORDER });
    const ts = String(clock++);
    const raw = JSON.stringify(certificateRequest());
    const send = () => request(app).post("/api/payment/initiate")
      .set("X-Partner-Id", "EXAMS").set("X-Timestamp", ts)
      .set("X-Signature", hmac(SECRET, canonicalRequest(ts, "POST", "/api/payment/initiate", raw)))
      .set("Content-Type", "application/json").send(raw);
    expect((await send()).status).toBe(201);
    const again = await send();
    expect(again.status).toBe(401);
    expect(again.body.code).toBe("PARTNER_REPLAY");
  });

  test.each([
    ["another site", "https://evil.example.com/r"],
    ["plain http", "http://exams.example.org/r"],
  ])("refuses a return URL on %s", async (_, return_url) => {
    const res = await signed("POST", "/api/payment/initiate", certificateRequest({ return_url }));
    expect(res.status).toBe(400);
    expect(service.initiatePartner).not.toHaveBeenCalled();
  });

  test("still enforces the certificate fee schedule", async () => {
    const res = await signed("POST", "/api/payment/initiate", certificateRequest({ amount: 1 }));
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("VALIDATION_ERROR");
  });

  test("may not collect other fee categories", async () => {
    const res = await signed("POST", "/api/payment/initiate", certificateRequest({ payment_category: "OTHER_FEE" }));
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("PARTNER_CATEGORY");
  });

  test("an application already paid for is not charged again", async () => {
    service.initiatePartner.mockRejectedValue(Object.assign(new Error("paid"), { code: "ALREADY_PAID", merchantTxnId: ORDER }));
    const res = await signed("POST", "/api/payment/initiate", certificateRequest());
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "ALREADY_PAID", merchantTxnId: ORDER });
  });
});

test("the public form cannot start a certificate payment", async () => {
  const { partner_ref, return_url, ...body } = certificateRequest();
  const res = await request(app).post("/api/payment/initiate").send(body);
  expect(res.status).toBe(403);
  expect(res.body.code).toBe("PARTNER_ONLY");
  expect(service.initiate).not.toHaveBeenCalled();
});

describe("checkout link", () => {
  const gateway = { action: "https://epay.sbi.bank.in/secure/AggregatorHostedListener", method: "POST", merchantTxnId: ORDER, fields: { EncryptTrans: "x", merchIdVal: "1" } };

  test("a valid link returns the SBI form and lets this browser read the receipt", async () => {
    service.checkout.mockResolvedValue({ summary: { status: "INITIATED" }, gateway });
    const res = await request(app).get(`/api/payment/checkout/${issueCheckoutToken(ORDER).token}`);
    expect(res.status).toBe(200);
    expect(res.body.gateway).toEqual(gateway);
    expect(res.headers["set-cookie"].join(";")).toMatch(`receipt_${ORDER}=`);
  });

  test("an expired link is refused", async () => {
    service.checkout.mockResolvedValue({ summary: { status: "INITIATED" }, gateway });
    const { token } = issueCheckoutToken(ORDER, Date.now() - 60 * 60 * 1000);
    const res = await request(app).get(`/api/payment/checkout/${token}`);
    expect(res.status).toBe(410);
    expect(res.body).not.toHaveProperty("gateway");
  });

  test("a tampered link is refused", async () => {
    const { token } = issueCheckoutToken(ORDER);
    const res = await request(app).get(`/api/payment/checkout/${token.replace(ORDER, "JNTUGV" + "f".repeat(24))}`);
    expect(res.status).toBe(404);
    expect(service.checkout).not.toHaveBeenCalled();
  });
});

describe("return to the partner", () => {
  test("after SBI's verified response the student goes back to the partner with a signed result", async () => {
    service.callback.mockResolvedValue({ merchantTxnId: ORDER, status: "SUCCESS" });
    service.getPartnerOrder.mockResolvedValue({
      merchantTxnId: ORDER, partner_id: "EXAMS", partner_ref: "EXM-2026-000123",
      partner_return_url: "https://exams.example.org/payment/result", amount: "250.00", status: "SUCCESS", bankTxnId: "5386708540212",
    });
    const res = await request(app).post("/api/payment/success").type("form").send({ encData: "x" });
    expect(res.status).toBe(303);
    const url = new URL(res.headers.location);
    expect(url.origin + url.pathname).toBe("https://exams.example.org/payment/result");
    const p = Object.fromEntries(url.searchParams);
    expect(p).toMatchObject({ merchantTxnId: ORDER, partner_ref: "EXM-2026-000123", status: "SUCCESS", amount: "250.00", atrn: "5386708540212" });
    expect(p.signature).toBe(hmac(SECRET, `${p.ts}.RESULT.${ORDER}|EXM-2026-000123|SUCCESS|250.00|5386708540212`));
  });

  test("this portal's own orders still go to the receipt page", async () => {
    service.callback.mockResolvedValue({ merchantTxnId: ORDER, status: "SUCCESS" });
    service.getPartnerOrder.mockResolvedValue({ merchantTxnId: ORDER, partner_id: null });
    const res = await request(app).post("/api/payment/success").type("form").send({ encData: "x" });
    expect(res.headers.location).toBe(`https://pay.example.org/payment/success?merchantTxnId=${ORDER}`);
  });
});

describe("partner status", () => {
  test("returns the partner's own order, re-checking open orders with SBI", async () => {
    service.getPartnerOrder
      .mockResolvedValueOnce({ merchantTxnId: ORDER, partner_id: "EXAMS", status: "INITIATED", amount: "250.00" })
      .mockResolvedValueOnce({ merchantTxnId: ORDER, partner_id: "EXAMS", partner_ref: "EXM-2026-000123", status: "SUCCESS", amount: "250.00", bankTxnId: "1", payment_mode: "UPI", gateway_response: JSON.stringify({ bankReferenceNumber: "693266219974" }) });
    const res = await signed("GET", `/api/payment/partner/status/${ORDER}`);
    expect(res.status).toBe(200);
    expect(service.verifyTransactionWithBank).toHaveBeenCalledWith(ORDER);
    expect(res.body).toMatchObject({ status: "SUCCESS", amount: "250.00", atrn: "1", bank_reference: "693266219974", payment_mode: "UPI", partner_ref: "EXM-2026-000123" });
  });

  test("hides orders that belong to someone else", async () => {
    service.getPartnerOrder.mockResolvedValue({ merchantTxnId: ORDER, partner_id: null, status: "SUCCESS" });
    const res = await signed("GET", `/api/payment/partner/status/${ORDER}`);
    expect(res.status).toBe(404);
  });

  test("requires a signature", async () => {
    const res = await request(app).get(`/api/payment/partner/status/${ORDER}`);
    expect(res.status).toBe(401);
  });
});

describe("CPDFCI partner (programme fees)", () => {
  const CP_SECRET = process.env.PARTNER_CPDFCI_SECRET;
  const cpdfci = (extra = {}) => ({
    student_roll: "CPDFCI-2027-0001", student_name: "Test Applicant", email: "a@example.org", mobile: "9876543210",
    course: "CPDFCI", college_code: "VV", payment_category: "PROGRAMME", payment_subtype: "REGISTRATION",
    amount: 500, partner_ref: "CPDFCI-2027-0001-REG", return_url: "https://cpdfci.example.org/api/payments/return", ...extra,
  });
  const send = body => signed("POST", "/api/payment/initiate", body, { secret: CP_SECRET, partner: "CPDFCI" });

  test("fee table is registration 500 and course fee 12000", () => {
    expect(PROGRAMME_FEES.CPDFCI.fees.REGISTRATION.amount).toBe(500);
    expect(PROGRAMME_FEES.CPDFCI.fees.COURSE_FEE.amount).toBe(12000);
  });

  test("registration and course fee both create orders, stored with the fee as payment type", async () => {
    service.initiatePartner.mockResolvedValue({ merchantTxnId: ORDER });
    expect((await send(cpdfci())).status).toBe(201);
    expect(service.initiatePartner.mock.calls[0][0]).toMatchObject({ payment_category: "PROGRAMME", course: "CPDFCI", payment_type: "REGISTRATION" });
    expect(service.initiatePartner.mock.calls[0][1]).toMatchObject({ id: "CPDFCI", ref: "CPDFCI-2027-0001-REG" });
    const cf = await send(cpdfci({ payment_subtype: "COURSE_FEE", amount: 12000, partner_ref: "CPDFCI-2027-0001-CF" }));
    expect(cf.status).toBe(201);
  });

  test.each([
    ["wrong amount", { amount: 1 }, "amount"],
    ["unknown fee", { payment_subtype: "HOSTEL" }, "payment_subtype"],
    ["bad application number", { student_roll: "20VV1A0501" }, "student_roll"],
    ["partner_ref not matching the fee", { partner_ref: "CPDFCI-2027-0001-CF" }, "partner_ref"],
    ["foreign return URL", { return_url: "https://exams.example.org/x" }, "return_url"],
  ])("rejects %s", async (_label, change, field) => {
    const res = await send(cpdfci(change));
    expect(res.status).toBe(400);
    expect(res.body.details.map(d => d.path[0])).toContain(field);
    expect(service.initiatePartner).not.toHaveBeenCalled();
  });

  test("CPDFCI may not start certificate payments, and EXAMS may not start CPDFCI payments", async () => {
    expect((await send(certificateRequest({ return_url: "https://cpdfci.example.org/r" }))).body.code).toBe("PARTNER_CATEGORY");
    expect((await signed("POST", "/api/payment/initiate", cpdfci({ return_url: "https://exams.example.org/r" }))).body.code).toBe("PARTNER_CATEGORY");
  });

  test("a CPDFCI request signed with the exams secret is rejected", async () => {
    const res = await signed("POST", "/api/payment/initiate", cpdfci(), { partner: "CPDFCI" });
    expect(res.status).toBe(401);
  });

  test("the public form cannot start a CPDFCI payment", async () => {
    const { partner_ref, return_url, ...body } = cpdfci();
    const res = await request(app).post("/api/payment/initiate").send(body);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("PARTNER_ONLY");
  });
});
