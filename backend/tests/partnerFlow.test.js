// Partner portal flow (partner server → this portal → SBI → back to the partner), end to end through the routes.
// Each partner has its own key pairs; messages are JWS (ES256) inside JWE (ECDH-ES+A256KW / A256GCM).
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { generateKeyPairSync, randomUUID } = require("node:crypto");
const jose = require("jose");

const KEY_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "partner-keys-"));
process.env.PARTNER_KEYS_DIR = KEY_DIR;
process.env.RECEIPT_SIGNING_KEY = "unit-test-key-with-at-least-32-bytes";
process.env.PARTNER_EXAMS_RETURN_ORIGIN = "https://exams.example.org";
process.env.PARTNER_CPDFCI_RETURN_ORIGIN = "https://cpdfci.example.org";
process.env.PARTNER_SPLSUPPLE_RETURN_ORIGIN = "https://exams.example.org";
process.env.APP_BASE_URL = "https://pay.example.org";
process.env.PAYMENTS_ENABLED = "true";
process.env.SBI_ENVIRONMENT = "LIVE";

const pair = () => generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const pem = (key, type) => key.export({ type, format: "pem" });
// This portal's keys, and each partner's keys (the tests play the partner).
const PAY = { sign: pair(), enc: pair() };
const PARTNER_KEYS = { EXAMS: { sign: pair(), enc: pair() }, CPDFCI: { sign: pair(), enc: pair() }, SPLSUPPLE: { sign: pair(), enc: pair() }, INTRUDER: { sign: pair(), enc: pair() } };
fs.mkdirSync(path.join(KEY_DIR, "pay"), { recursive: true });
fs.writeFileSync(path.join(KEY_DIR, "pay", "sign.pem"), pem(PAY.sign.privateKey, "pkcs8"));
fs.writeFileSync(path.join(KEY_DIR, "pay", "enc.pem"), pem(PAY.enc.privateKey, "pkcs8"));
for (const id of ["EXAMS", "CPDFCI", "SPLSUPPLE"]) {
  const dir = path.join(KEY_DIR, "partners", id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "sign.pub.pem"), pem(PARTNER_KEYS[id].sign.publicKey, "spki"));
  fs.writeFileSync(path.join(dir, "enc.pub.pem"), pem(PARTNER_KEYS[id].enc.publicKey, "spki"));
}
afterAll(() => fs.rmSync(KEY_DIR, { recursive: true, force: true }));

jest.mock("../src/services/paymentService", () => ({
  initiate: jest.fn(),
  initiatePartner: jest.fn(),
  checkout: jest.fn(),
  getPartnerOrder: jest.fn(),
  verifyTransactionWithBank: jest.fn(),
  callback: jest.fn(),
  cancelOrder: jest.fn(),
}));

const express = require("express");
const bodyParser = require("body-parser");
const request = require("supertest");
const service = require("../src/services/paymentService");
const routes = require("../src/routes/payments");
const { keyId } = require("../src/utils/partnerAuth");
const { issueCheckoutToken } = require("../src/utils/checkoutToken");
const { CERTIFICATE_FEES, PROGRAMME_FEES } = require("../src/validators/paymentValidator");

const app = express();
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: false }));
app.use("/api/payment", routes);

const ORDER = "JNTUGV0123456789abcdef01234567";
const certificateRequest = (extra = {}) => ({
  student_roll: "20VV1A0501", student_name: "Test Student", email: "s@example.org", mobile: "9876543210",
  course: "BTECH", payment_category: "CERTIFICATE", payment_type: "CERTIFICATE",
  payment_subtype: "PC", amount: CERTIFICATE_FEES.PC,
  partner_ref: "EXM-2026-000123", return_url: "https://exams.example.org/payment/result", ...extra,
});

const enc = new TextEncoder(), dec = new TextDecoder();
const now = () => Math.floor(Date.now() / 1000);

/** What a partner sends: JWS(claims) signed with its key, inside a JWE to this portal (POST) or as a Bearer token (GET). */
async function buildMessage(method, urlPath, data, { partner = "EXAMS", signer = partner, iat = now(), exp, jti = randomUUID(),
  aud = "pay.jntugv.edu.in", iss = partner, htu = urlPath, encryptTo = PAY.enc.publicKey } = {}) {
  const claims = { iss, aud, iat, exp: exp ?? iat + 120, jti, htm: method, htu, ...(data === undefined ? {} : { data }) };
  const signKey = PARTNER_KEYS[signer].sign;
  const jws = await new jose.CompactSign(enc.encode(JSON.stringify(claims)))
    .setProtectedHeader({ alg: "ES256", kid: keyId(signKey.publicKey) }).sign(signKey.privateKey);
  if (method === "GET") return jws;
  return new jose.CompactEncrypt(enc.encode(jws))
    .setProtectedHeader({ alg: "ECDH-ES+A256KW", enc: "A256GCM", kid: keyId(encryptTo) }).encrypt(encryptTo);
}

/** Open this portal's encrypted, signed reply as the partner would. */
async function openReply(jwe, partner = "EXAMS", payKey = PAY.sign.publicKey) {
  const { plaintext } = await jose.compactDecrypt(jwe, PARTNER_KEYS[partner].enc.privateKey);
  const { payload, protectedHeader } = await jose.compactVerify(dec.decode(plaintext), payKey);
  return { claims: JSON.parse(dec.decode(payload)), header: protectedHeader };
}

async function send(method, urlPath, message, partner, ip) {
  let req = request(app)[method.toLowerCase()](urlPath).set("X-Partner-Id", partner);
  if (ip) req = req.set("X-Real-IP", ip); // as nginx passes it (trusted from loopback only)
  req = method === "GET" ? req.set("Authorization", `Bearer ${message}`) : req.set("Content-Type", "application/jose").send(message);
  const res = await req;
  if (!String(res.headers["content-type"] || "").startsWith("application/jose")) return { status: res.status, body: res.body, plain: true };
  const { claims } = await openReply(res.text, partner);
  expect(claims.status).toBe(res.status);
  return { status: res.status, body: claims.data, claims };
}

/** A signed (and, for POST, encrypted) partner request; the reply is decrypted and verified. */
async function signed(method, urlPath, data, opts = {}) {
  const partner = opts.partner || "EXAMS";
  return send(method, urlPath, await buildMessage(method, urlPath, data, opts), partner, opts.ip);
}

const controller = require("../src/controllers/paymentController");
beforeEach(() => {
  jest.resetAllMocks();
  service.verifyTransactionWithBank.mockResolvedValue(null);
  controller._bankChecks.clear();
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
    ["another key's signature", { signer: "INTRUDER" }, "PARTNER_SIGNATURE"],
    ["old iat", { iat: now() - 3600 }, "PARTNER_TIMESTAMP"],
    ["lifetime over 5 minutes", { exp: now() + 3600 }, "PARTNER_TIMESTAMP"],
    ["wrong audience", { aud: "someone-else" }, "PARTNER_CLAIMS"],
    ["iss of another partner", { iss: "CPDFCI" }, "PARTNER_CLAIMS"],
    ["token made for another path", { htu: "/api/payment/partner/status/x" }, "PARTNER_CLAIMS"],
    ["short jti", { jti: "1" }, "PARTNER_CLAIMS"],
    ["unknown partner", { partner: "HOSTEL", signer: "EXAMS" }, "PARTNER_UNKNOWN"],
  ])("rejects a request with %s", async (_, opts, code) => {
    const res = await signed("POST", "/api/payment/initiate", certificateRequest(), opts);
    expect(res.status).toBe(401);
    expect(res.plain).toBe(true);
    expect(res.body.code).toBe(code);
    expect(service.initiatePartner).not.toHaveBeenCalled();
  });

  test("refuses a plain JSON body: requests must be encrypted", async () => {
    const res = await request(app).post("/api/payment/initiate").set("X-Partner-Id", "EXAMS").send(certificateRequest());
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("PARTNER_ENCRYPTION_REQUIRED");
  });

  test("refuses a request encrypted to another key, or changed in transit", async () => {
    const other = await buildMessage("POST", "/api/payment/initiate", certificateRequest(), { encryptTo: PARTNER_KEYS.INTRUDER.enc.publicKey });
    expect((await send("POST", "/api/payment/initiate", other, "EXAMS")).body.code).toBe("PARTNER_DECRYPT");
    const jwe = (await buildMessage("POST", "/api/payment/initiate", certificateRequest())).split(".");
    jwe[3] = (jwe[3][0] === "A" ? "B" : "A") + jwe[3].slice(1); // flip ciphertext
    const res = await send("POST", "/api/payment/initiate", jwe.join("."), "EXAMS");
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("PARTNER_DECRYPT");
    expect(service.initiatePartner).not.toHaveBeenCalled();
  });

  test("rejects the same request (jti) twice", async () => {
    service.initiatePartner.mockResolvedValue({ merchantTxnId: ORDER });
    const message = await buildMessage("POST", "/api/payment/initiate", certificateRequest());
    expect((await send("POST", "/api/payment/initiate", message, "EXAMS")).status).toBe(201);
    const again = await send("POST", "/api/payment/initiate", message, "EXAMS");
    expect(again.status).toBe(401);
    expect(again.body.code).toBe("PARTNER_REPLAY");
  });

  test("the reply is signed by this portal and readable only by the partner", async () => {
    service.initiatePartner.mockResolvedValue({ merchantTxnId: ORDER });
    const message = await buildMessage("POST", "/api/payment/initiate", certificateRequest());
    const res = await request(app).post("/api/payment/initiate").set("X-Partner-Id", "EXAMS").set("Content-Type", "application/jose").send(message);
    expect(res.headers["content-type"]).toMatch(/^application\/jose/);
    expect(res.text).not.toContain(ORDER);
    await expect(jose.compactDecrypt(res.text, PARTNER_KEYS.CPDFCI.enc.privateKey)).rejects.toThrow();
    const { claims, header } = await openReply(res.text);
    expect(header).toMatchObject({ alg: "ES256", kid: keyId(PAY.sign.publicKey) });
    expect(claims).toMatchObject({ iss: "pay.jntugv.edu.in", aud: "EXAMS", purpose: "response", status: 201, data: { merchantTxnId: ORDER } });
  });

  test.each([
    ["another site", "https://evil.example.com/r"],
    ["plain http", "http://exams.example.org/r"],
  ])("refuses a return URL on %s", async (_, return_url) => {
    const res = await signed("POST", "/api/payment/initiate", certificateRequest({ return_url }));
    expect(res.status).toBe(400);
    expect(service.initiatePartner).not.toHaveBeenCalled();
  });

  test("the partner owns the amount: its signed amount is taken as sent and frozen on the order", async () => {
    service.initiatePartner.mockResolvedValue({ merchantTxnId: ORDER });
    const res = await signed("POST", "/api/payment/initiate", certificateRequest({ amount: 300 }));
    expect(res.status).toBe(201);
    expect(res.body.amount).toBe("300.00");
    expect(service.initiatePartner.mock.calls[0][0].amount).toBe(300);
    const bad = await signed("POST", "/api/payment/initiate", certificateRequest({ amount: 0 }));
    expect(bad.status).toBe(400);
    expect(bad.body.details[0].path).toEqual(["amount"]);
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
      payment_mode: "NB", gateway_response: JSON.stringify({ serviceCharge: "15.00", gst: "2.70", transactionDate: "2026-12-16 10:28:15" }),
    });
    const res = await request(app).post("/api/payment/success").type("form").send({ encData: "x" });
    expect(res.status).toBe(303);
    const url = new URL(res.headers.location);
    expect(url.origin + url.pathname).toBe("https://exams.example.org/payment/result");
    expect([...url.searchParams.keys()]).toEqual(["result"]);
    expect(res.headers.location).not.toContain(ORDER);
    const { claims } = await openReply(url.searchParams.get("result"));
    expect(claims).toMatchObject({ iss: "pay.jntugv.edu.in", aud: "EXAMS", purpose: "result" });
    expect(claims.data).toEqual({ merchantTxnId: ORDER, partner_ref: "EXM-2026-000123", status: "SUCCESS", amount: "250.00", atrn: "5386708540212",
      payment_mode: "NB", paid_at: "2026-12-16 10:28:15",
      transaction_charge: "15.00", gst_on_charge: "2.70", total_charges: "17.70", charges_paid_by: "STUDENT", total_paid: "267.70",
      settlement: { settled: false, paid_out: false, category: "IN_PROCESS", stage: null, label: null, bank_description: null, last_checked_at: null } });
  });

  test("cancel on the payment page closes the order and returns a signed CANCELLED result", async () => {
    service.cancelOrder.mockResolvedValue({
      merchantTxnId: ORDER, partner_id: "EXAMS", partner_ref: "EXM-2026-000123",
      partner_return_url: "https://exams.example.org/payment/result", amount: "250.00", status: "CANCELLED", bankTxnId: null,
    });
    const { token } = issueCheckoutToken(ORDER);
    const res = await request(app).post(`/api/payment/checkout/${token}/cancel`);
    expect(res.status).toBe(200);
    expect(service.cancelOrder).toHaveBeenCalledWith(ORDER);
    const url = new URL(res.body.redirect);
    expect(url.origin + url.pathname).toBe("https://exams.example.org/payment/result");
    const { claims } = await openReply(url.searchParams.get("result"));
    expect(claims.data).toMatchObject({ merchantTxnId: ORDER, status: "CANCELLED", atrn: "" });
  });

  test("cancel works on an expired link but not on a forged one", async () => {
    service.cancelOrder.mockResolvedValue({ merchantTxnId: ORDER, partner_id: null, status: "CANCELLED" });
    const { token } = issueCheckoutToken(ORDER, Date.now() - 60 * 60 * 1000);
    const ok = await request(app).post(`/api/payment/checkout/${token}/cancel`);
    expect(ok.body).toEqual({ status: "CANCELLED", redirect: `https://pay.example.org/payment/failure?merchantTxnId=${ORDER}` });
    service.cancelOrder.mockClear();
    const forged = await request(app).post(`/api/payment/checkout/${token.slice(0, -4)}0000/cancel`);
    expect(forged.status).toBe(404);
    expect(service.cancelOrder).not.toHaveBeenCalled();
  });

  test.each([["CANCELLED"], ["EXPIRED"], ["FAILED"]])("a %s return goes to the failure page", async status => {
    service.callback.mockResolvedValue({ merchantTxnId: ORDER, status });
    service.getPartnerOrder.mockResolvedValue({ merchantTxnId: ORDER, partner_id: null });
    const res = await request(app).post("/api/payment/failure").type("form").send({ encData: "x" });
    expect(res.headers.location).toBe(`https://pay.example.org/payment/failure?merchantTxnId=${ORDER}`);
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

  test("asks SBI about an open order at most once per 30 seconds; polls at the same moment share one check", async () => {
    const open = { merchantTxnId: ORDER, partner_id: "EXAMS", partner_ref: "R", status: "PENDING", amount: "250.00" };
    service.getPartnerOrder.mockResolvedValue(open);
    let finish;
    service.verifyTransactionWithBank.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const together = [signed("GET", `/api/payment/partner/status/${ORDER}`), signed("GET", `/api/payment/partner/status/${ORDER}`)];
    await new Promise(resolve => setTimeout(resolve, 50));
    finish(null);
    for (const res of await Promise.all(together)) expect(res.body).toMatchObject({ status: "PENDING" });
    expect(service.verifyTransactionWithBank).toHaveBeenCalledTimes(1);
    // Within the window: answered from the database, SBI is not asked again.
    expect((await signed("GET", `/api/payment/partner/status/${ORDER}`)).body).toMatchObject({ status: "PENDING" });
    expect(service.verifyTransactionWithBank).toHaveBeenCalledTimes(1);
    // After the window SBI is asked again; a failed check still answers with the stored order.
    controller._bankChecks.set(ORDER, { at: Date.now() - 31000, running: null });
    service.verifyTransactionWithBank.mockRejectedValueOnce(Object.assign(new TypeError("fetch failed"), { code: "SBI_UNREACHABLE" }));
    expect((await signed("GET", `/api/payment/partner/status/${ORDER}`)).body).toMatchObject({ status: "PENDING" });
    expect(service.verifyTransactionWithBank).toHaveBeenCalledTimes(2);
    // Another order has its own window.
    const other = "JNTUGV0123456789abcdef0000000";
    service.getPartnerOrder.mockResolvedValue({ ...open, merchantTxnId: other });
    await signed("GET", `/api/payment/partner/status/${other}`);
    expect(service.verifyTransactionWithBank).toHaveBeenCalledTimes(3);
  });

  test("carries SBI's transaction charge for the partner's receipt", async () => {
    const order = (mode, fee, gst, amount = "1.00") => ({ merchantTxnId: ORDER, partner_id: "EXAMS", partner_ref: "R", status: "SUCCESS", amount, bankTxnId: "7304969688027",
      payment_mode: mode, gateway_response: JSON.stringify({ serviceCharge: fee, gst, transactionDate: "2026-12-16 10:28:15" }) });
    // RuPay credit card / credit line on UPI (e.g. CRED): 1.25% of Rs.1 = Rs.0.01, paid by the student.
    service.getPartnerOrder.mockResolvedValueOnce(order("UPI", "0.01", "0.00"));
    let res = await signed("GET", `/api/payment/partner/status/${ORDER}`);
    expect(res.body).toMatchObject({ amount: "1.00", transaction_charge: "0.01", gst_on_charge: "0.00", total_charges: "0.01", charges_paid_by: "STUDENT", total_paid: "1.01", paid_at: "2026-12-16 10:28:15" });
    // Plain UPI: no charge.
    service.getPartnerOrder.mockResolvedValueOnce(order("UPI", "0.00", "0.00"));
    res = await signed("GET", `/api/payment/partner/status/${ORDER}`);
    expect(res.body).toMatchObject({ total_charges: "0.00", charges_paid_by: null, total_paid: "1.00" });
    // UPI above Rs.2,000: flat Rs.5 + GST, borne by the University, not by the student.
    service.getPartnerOrder.mockResolvedValueOnce(order("UPI", "5.00", "0.90", "7500.00"));
    res = await signed("GET", `/api/payment/partner/status/${ORDER}`);
    expect(res.body).toMatchObject({ total_charges: "5.90", charges_paid_by: "UNIVERSITY", total_paid: "7500.00" });
  });

  test("says whether SBI has settled a paid order, re-asking SBI at most once an hour per order", async () => {
    const order = (description, checkedMinutesAgo, status = "SUCCESS") => ({ merchantTxnId: ORDER, partner_id: "EXAMS", partner_ref: "R", status, amount: "250.00",
      bankTxnId: "7304969688027", payment_mode: "UPI",
      gateway_response: JSON.stringify({ statusDescription: description, verifiedAt: new Date(Date.now() - checkedMinutesAgo * 60000).toISOString() }) });
    // In clearing, last asked 2 hours ago: SBI is asked again and now says paid out.
    const paidOut = order("Transaction Paid Out", 0);
    service.getPartnerOrder.mockResolvedValueOnce(order("Payment In Clearing", 120)).mockResolvedValueOnce(paidOut);
    service.verifyTransactionWithBank.mockResolvedValueOnce(paidOut);
    let res = await signed("GET", `/api/payment/partner/status/${ORDER}`);
    expect(service.verifyTransactionWithBank).toHaveBeenCalledWith(ORDER);
    expect(res.body).toMatchObject({ status: "SUCCESS",
      settlement: { settled: true, paid_out: true, category: "PAID_OUT", stage: "PAID_OUT", label: "Paid out", bank_description: "Transaction Paid Out" } });
    // Asked 10 minutes ago: answered from what the portal holds, SBI is not asked.
    service.verifyTransactionWithBank.mockClear();
    service.getPartnerOrder.mockResolvedValueOnce(order("Payment In Clearing", 10));
    res = await signed("GET", `/api/payment/partner/status/${ORDER}`);
    expect(service.verifyTransactionWithBank).not.toHaveBeenCalled();
    expect(res.body.settlement).toMatchObject({ settled: false, stage: "CLEARING", label: "In clearing" });
    // Settled but not paid out, last asked 10 hours ago: SBI is asked again (the payout is still to come).
    const settled = order("Transaction Settled", 600);
    controller._bankChecks.clear(); // each step stands for a poll hours later, outside the 30-second window
    service.getPartnerOrder.mockResolvedValueOnce(settled).mockResolvedValueOnce(settled);
    service.verifyTransactionWithBank.mockResolvedValueOnce(settled);
    res = await signed("GET", `/api/payment/partner/status/${ORDER}`);
    expect(service.verifyTransactionWithBank).toHaveBeenCalledTimes(1);
    expect(res.body.settlement).toMatchObject({ settled: true, paid_out: false, category: "AWAITING_PAYOUT", stage: "SETTLED" });
    // Paid out: never asked again.
    service.verifyTransactionWithBank.mockClear();
    service.getPartnerOrder.mockResolvedValueOnce(order("Transaction Paid Out", 6000));
    res = await signed("GET", `/api/payment/partner/status/${ORDER}`);
    expect(service.verifyTransactionWithBank).not.toHaveBeenCalled();
    expect(res.body.settlement).toMatchObject({ paid_out: true, category: "PAID_OUT" });
    // SBI unreachable: the last known stage is still returned.
    controller._bankChecks.clear();
    service.getPartnerOrder.mockResolvedValueOnce(order("Transaction Hold", 120));
    service.verifyTransactionWithBank.mockRejectedValueOnce(new Error("timeout"));
    res = await signed("GET", `/api/payment/partner/status/${ORDER}`);
    expect(res.status).toBe(200);
    expect(res.body.settlement).toMatchObject({ settled: false, stage: "HOLD" });
    // Not paid, or refunded: no settlement.
    service.getPartnerOrder.mockResolvedValueOnce(order("Transaction Refunded", 120, "REFUNDED"));
    res = await signed("GET", `/api/payment/partner/status/${ORDER}`);
    expect(res.body).toMatchObject({ status: "REFUNDED", settlement: null });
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
  const cpdfci = (extra = {}) => ({
    student_roll: "CPDFCI-2027-0001", student_name: "Test Applicant", email: "a@example.org", mobile: "9876543210",
    course: "CPDFCI", college_code: "VV", payment_category: "PROGRAMME", payment_subtype: "REGISTRATION",
    amount: 500, partner_ref: "CPDFCI-2027-0001-REG", return_url: "https://cpdfci.example.org/api/payments/return", ...extra,
  });
  const send = body => signed("POST", "/api/payment/initiate", body, { partner: "CPDFCI" });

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
    ["no amount", { amount: 0 }, "amount"],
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

  test("a CPDFCI request signed with the exams key is rejected", async () => {
    const res = await signed("POST", "/api/payment/initiate", cpdfci(), { partner: "CPDFCI", signer: "EXAMS" });
    expect(res.status).toBe(401);
  });

  test("the public form cannot start a CPDFCI payment", async () => {
    const { partner_ref, return_url, ...body } = cpdfci();
    const res = await request(app).post("/api/payment/initiate").send(body);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("PARTNER_ONLY");
  });
});

describe("Special Supplementary Examinations partner", () => {
  const special = (extra = {}) => ({
    student_roll: "22VV1D5801", student_name: "Test Candidate", email: "c@example.org", mobile: "9876543210",
    course: "MTECH", payment_category: "SPECIAL_SUPPLEMENTARY", payment_subtype: "SUBJECT", regulation: "R20",
    subject_count: 3, amount: 22500, partner_ref: "SPL-2026-000045",
    return_url: "https://exams.example.org/specialsupple/payment/result", ...extra,
  });
  const send = (body, opts = {}) => signed("POST", "/api/payment/initiate", body, { partner: "SPLSUPPLE", ...opts });

  test("3 subjects at 7,500 each creates an order and records what was paid for", async () => {
    service.initiatePartner.mockResolvedValue({ merchantTxnId: ORDER });
    const res = await send(special());
    expect(res.status).toBe(201);
    expect(res.body.amount).toBe("22500.00");
    expect(service.initiatePartner.mock.calls[0][0]).toMatchObject({
      payment_category: "SPECIAL_SUPPLEMENTARY", payment_type: "SUBJECT", course: "MTECH", remarks: "3 subjects; R20",
    });
    expect(service.initiatePartner.mock.calls[0][1]).toMatchObject({ id: "SPLSUPPLE", ref: "SPL-2026-000045" });
  });

  test("a project is charged 7,500", async () => {
    service.initiatePartner.mockResolvedValue({ merchantTxnId: ORDER });
    expect((await send(special({ payment_subtype: "PROJECT", subject_count: 1, amount: 7500 }))).status).toBe(201);
  });

  test.each([
    ["a negative amount", { amount: -7500 }, "amount"],
    ["no subject count", { subject_count: undefined }, "subject_count"],
    ["too many subjects", { subject_count: 21, amount: 157500 }, "subject_count"],
    ["unknown regulation", { regulation: "R99" }, "regulation"],
    ["Ph.D.", { course: "PHD" }, "course"],
    ["unknown subtype", { payment_subtype: "LAB" }, "payment_subtype"],
    ["foreign return URL", { return_url: "https://cpdfci.example.org/x" }, "return_url"],
  ])("rejects %s", async (_label, change, field) => {
    const res = await send(special(change));
    expect(res.status).toBe(400);
    expect(res.body.details.map(d => d.path[0])).toContain(field);
    expect(service.initiatePartner).not.toHaveBeenCalled();
  });

  test("other partners and the public form cannot start special supplementary payments", async () => {
    expect((await signed("POST", "/api/payment/initiate", special())).body.code).toBe("PARTNER_CATEGORY");
    expect((await send(special(), { signer: "EXAMS" })).status).toBe(401);
    const { partner_ref, return_url, ...body } = special();
    expect((await request(app).post("/api/payment/initiate").send(body)).body.code).toBe("PARTNER_ONLY");
  });
});

describe("key rotation and published keys", () => {
  const examsDir = path.join(KEY_DIR, "partners", "EXAMS");
  const payDir = path.join(KEY_DIR, "pay");
  afterEach(() => {
    for (const f of [path.join(examsDir, "sign.next.pub.pem"), path.join(payDir, "enc.next.pem"), path.join(payDir, "sign.next.pem")]) fs.rmSync(f, { force: true });
  });

  test("key files are parsed once and looked at again only after the re-check interval", () => {
    const { partnerConfig } = require("../src/utils/partnerAuth");
    const before = process.env.PARTNER_KEY_RECHECK_MS;
    process.env.PARTNER_KEY_RECHECK_MS = "60000";
    try {
      partnerConfig("EXAMS"); // fills the cache
      const reads = jest.spyOn(fs, "readFileSync");
      const stats = jest.spyOn(fs, "statSync");
      for (let i = 0; i < 5; i++) expect(partnerConfig("EXAMS").keys.sign[0].kid).toBe(keyId(PARTNER_KEYS.EXAMS.sign.publicKey));
      expect(reads).not.toHaveBeenCalled();
      expect(stats).not.toHaveBeenCalled();
      // A key installed during the window is picked up at the next re-check.
      fs.writeFileSync(path.join(examsDir, "sign.next.pub.pem"), pem(PARTNER_KEYS.INTRUDER.sign.publicKey, "spki"));
      expect(partnerConfig("EXAMS").keys.sign).toHaveLength(1);
      process.env.PARTNER_KEY_RECHECK_MS = "0";
      expect(partnerConfig("EXAMS").keys.sign).toHaveLength(2);
      reads.mockRestore(); stats.mockRestore();
    } finally {
      process.env.PARTNER_KEY_RECHECK_MS = before;
    }
  });

  test("a partner's next signing key is accepted alongside the current one, and only once installed", async () => {
    service.initiatePartner.mockResolvedValue({ merchantTxnId: ORDER });
    expect((await signed("POST", "/api/payment/initiate", certificateRequest(), { signer: "INTRUDER" })).status).toBe(401);
    fs.writeFileSync(path.join(examsDir, "sign.next.pub.pem"), pem(PARTNER_KEYS.INTRUDER.sign.publicKey, "spki"));
    expect((await signed("POST", "/api/payment/initiate", certificateRequest(), { signer: "INTRUDER" })).status).toBe(201);
    expect((await signed("POST", "/api/payment/initiate", certificateRequest())).status).toBe(201);
  });

  test("requests encrypted to this portal's next key are decrypted during a rotation", async () => {
    service.initiatePartner.mockResolvedValue({ merchantTxnId: ORDER });
    const next = pair();
    const message = await buildMessage("POST", "/api/payment/initiate", certificateRequest(), { encryptTo: next.publicKey });
    expect((await send("POST", "/api/payment/initiate", message, "EXAMS")).body.code).toBe("PARTNER_DECRYPT");
    fs.writeFileSync(path.join(payDir, "enc.next.pem"), pem(next.privateKey, "pkcs8"));
    const again = await buildMessage("POST", "/api/payment/initiate", certificateRequest(), { encryptTo: next.publicKey });
    expect((await send("POST", "/api/payment/initiate", again, "EXAMS")).status).toBe(201);
  });

  test("JWKS lists current and next public keys only, with their key IDs", async () => {
    fs.writeFileSync(path.join(payDir, "sign.next.pem"), pem(pair().privateKey, "pkcs8"));
    const res = await request(app).get("/api/payment/partner/jwks.json");
    expect(res.status).toBe(200);
    expect(res.body.keys).toHaveLength(3);
    expect(res.body.keys[0]).toMatchObject({ kty: "EC", crv: "P-256", use: "sig", alg: "ES256", kid: keyId(PAY.sign.publicKey) });
    expect(res.body.keys.map(k => k.use)).toEqual(["sig", "sig", "enc"]);
    for (const k of res.body.keys) expect(k).not.toHaveProperty("d");
  });

  test("a partner without installed public keys is switched off", async () => {
    fs.renameSync(examsDir, examsDir + ".off");
    try {
      const res = await signed("POST", "/api/payment/initiate", certificateRequest());
      expect(res.body.code).toBe("PARTNER_UNKNOWN");
    } finally {
      fs.renameSync(examsDir + ".off", examsDir);
    }
  });
});

describe("test payments (Rs.1-10)", () => {
  const splsupple = (extra = {}) => ({
    payment_category: "SPECIAL_SUPPLEMENTARY", payment_subtype: "SUBJECT", subject_count: 2, amount: 15000,
    regulation: "R20", course: "MTECH", student_roll: "22VV1D5801", student_name: "Test Candidate", email: "c@example.org",
    mobile: "9876543210", partner_ref: "SPL-2026-000045", return_url: "https://exams.example.org/specialsupple/payment/result", ...extra,
  });
  const today = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
  beforeEach(() => {
    service.initiatePartner.mockReset().mockResolvedValue({ merchantTxnId: ORDER });
    process.env.PARTNER_TEST_PAYMENTS = `SPLSUPPLE@${today}`;
  });
  afterAll(() => { delete process.env.PARTNER_TEST_PAYMENTS; });

  test("a test payment of 1-10 INR is accepted, marked, and every other field still checked", async () => {
    const res = await signed("POST", "/api/payment/initiate", splsupple({ amount: 1, test_payment: true }), { partner: "SPLSUPPLE" });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ amount: "1.00", test: true });
    expect(res.body).not.toHaveProperty("fee");
    const [data] = service.initiatePartner.mock.calls[0];
    expect(data.amount).toBe(1);
    expect(data.remarks).toMatch(/^\[TEST Rs\.1\] 2 subjects; R20/);
    expect(data.is_test).toBe(true);
    const bad = await signed("POST", "/api/payment/initiate", splsupple({ amount: 1, test_payment: true, regulation: "R99" }), { partner: "SPLSUPPLE" });
    expect(bad.status).toBe(400);
  });

  test.each([[0.5], [11], [7500], [1.234], ["5"]])("test amount %p is refused", async amount => {
    const res = await signed("POST", "/api/payment/initiate", splsupple({ amount, test_payment: true }), { partner: "SPLSUPPLE" });
    expect(res.status).toBe(400);
    expect(res.body.details[0].path).toEqual(["amount"]);
  });

  test("not switched on, expired, or another partner: refused; production amounts unchanged", async () => {
    process.env.PARTNER_TEST_PAYMENTS = "SPLSUPPLE@2020-01-01";
    expect((await signed("POST", "/api/payment/initiate", splsupple({ amount: 1, test_payment: true }), { partner: "SPLSUPPLE" })).body.code).toBe("PARTNER_TEST_DISABLED");
    process.env.PARTNER_TEST_PAYMENTS = `SPLSUPPLE@${today}`;
    const exams = await signed("POST", "/api/payment/initiate", certificateRequest({ amount: 1, test_payment: true }));
    expect(exams.body.code).toBe("PARTNER_TEST_DISABLED");
    const prod = await signed("POST", "/api/payment/initiate", splsupple({ amount: 1 }), { partner: "SPLSUPPLE" });
    expect(prod.status).toBe(201); // without test_payment a small amount is a real payment of that amount
    expect(service.initiatePartner.mock.calls.at(-1)[0]).toMatchObject({ amount: 1 });
    expect(service.initiatePartner.mock.calls.at(-1)[0].is_test).toBeUndefined();
    expect((await signed("POST", "/api/payment/initiate", splsupple(), { partner: "SPLSUPPLE" })).status).toBe(201);
    expect(service.initiatePartner.mock.calls.at(-1)[0].remarks).not.toMatch(/TEST/);
    expect(service.initiatePartner.mock.calls.at(-1)[0].is_test).toBeUndefined();
  });

  test("a partner's pilot roll list limits test payments only", async () => {
    process.env.PARTNER_SPLSUPPLE_TEST_ROLLS = "22VV5A1273, 21vv5a0001";
    try {
      const other = await signed("POST", "/api/payment/initiate", splsupple({ amount: 1, test_payment: true }), { partner: "SPLSUPPLE" });
      expect(other.status).toBe(403);
      expect(other.body.code).toBe("PARTNER_TEST_ROLL");
      for (const roll of ["22VV5A1273", "22vv5a1273", "21VV5A0001"]) {
        const ok = await signed("POST", "/api/payment/initiate", splsupple({ amount: 1, test_payment: true, student_roll: roll }), { partner: "SPLSUPPLE" });
        expect(ok.status).toBe(201);
      }
      // A real payment for any roll number is not affected.
      expect((await signed("POST", "/api/payment/initiate", splsupple(), { partner: "SPLSUPPLE" })).status).toBe(201);
    } finally {
      delete process.env.PARTNER_SPLSUPPLE_TEST_ROLLS;
    }
  });

  test("the signed result and status check say test: true", async () => {
    service.callback.mockResolvedValue({ merchantTxnId: ORDER, status: "SUCCESS" });
    service.getPartnerOrder.mockResolvedValue({ merchantTxnId: ORDER, partner_id: "SPLSUPPLE", partner_ref: "SPL-1",
      partner_return_url: "https://exams.example.org/specialsupple/payment/result", amount: "1.00", status: "SUCCESS", bankTxnId: "1", remarks: "[TEST Rs.1 for fee Rs.7500] 1 subject" });
    const res = await request(app).post("/api/payment/success").type("form").send({ encData: "x" });
    const { claims } = await openReply(new URL(res.headers.location).searchParams.get("result"), "SPLSUPPLE");
    expect(claims.data).toMatchObject({ status: "SUCCESS", amount: "1.00", test: true });
  });

  test("an order marked is_test is a test in the status reply, whatever its remarks", async () => {
    service.getPartnerOrder.mockResolvedValue({ merchantTxnId: ORDER, partner_id: "SPLSUPPLE", partner_ref: "SPL-1", amount: "1.00", status: "SUCCESS",
      bankTxnId: "1", remarks: null, is_test: 1, gateway_response: JSON.stringify({ statusDescription: "Transaction Settled" }) });
    const res = await signed("GET", `/api/payment/partner/status/${ORDER}`, undefined, { partner: "SPLSUPPLE" });
    expect(res.status).toBe(200);
    expect(res.body.test).toBe(true);
  });
});

describe("network allowlist (PARTNER_<ID>_ALLOWED_IPS)", () => {
  const partnerSource = require("../src/utils/partnerSource");
  beforeEach(() => {
    process.env.PARTNER_EXAMS_ALLOWED_IPS = "203.0.113.10";
    service.initiatePartner.mockResolvedValue({ merchantTxnId: ORDER });
    partnerSource.reset();
  });
  afterAll(() => { delete process.env.PARTNER_EXAMS_ALLOWED_IPS; delete process.env.PARTNER_IP_ALLOWLIST_MODE; });

  test("log mode: a call from another server is accepted but recorded as not on the list", async () => {
    delete process.env.PARTNER_IP_ALLOWLIST_MODE;
    const res = await signed("POST", "/api/payment/initiate", certificateRequest(), { ip: "198.51.100.20" });
    expect(res.status).toBe(201);
    expect(partnerSource.describe("EXAMS").recent[0]).toMatchObject({ address: "198.51.100.20", allowed: false, verified: true });
  });

  test("enforce mode: another server is refused before any key work; the listed server is accepted", async () => {
    process.env.PARTNER_IP_ALLOWLIST_MODE = "enforce";
    const refused = await signed("POST", "/api/payment/initiate", certificateRequest(), { ip: "198.51.100.20" });
    expect(refused.status).toBe(403);
    expect(refused.body.code).toBe("PARTNER_SOURCE_IP");
    expect(service.initiatePartner).not.toHaveBeenCalled();
    const status = await signed("GET", `/api/payment/partner/status/${ORDER}`, undefined, { ip: "198.51.100.20" });
    expect(status.status).toBe(403);
    const ok = await signed("POST", "/api/payment/initiate", certificateRequest(), { ip: "203.0.113.10" });
    expect(ok.status).toBe(201);
  });

  test("a forged X-Real-IP from outside nginx is not trusted", () => {
    const { clientIp } = require("../src/middleware/rateLimit");
    expect(clientIp({ socket: { remoteAddress: "198.51.100.20" }, headers: { "x-real-ip": "203.0.113.10" } })).toBe("198.51.100.20");
    expect(clientIp({ socket: { remoteAddress: "127.0.0.1" }, headers: { "x-real-ip": "203.0.113.10" } })).toBe("203.0.113.10");
  });
});
