// Public services stay closed unless listed in PUBLIC_SERVICES; testers open them with the preview key.
process.env.RECEIPT_SIGNING_KEY = "unit-test-key-with-at-least-32-bytes";
process.env.SERVICE_PREVIEW_KEY = "preview-key-for-tests-0123456789abcdef";
process.env.PAYMENTS_ENABLED = "true";
process.env.SBI_ENVIRONMENT = "LIVE";

jest.mock("../src/services/paymentService", () => ({ initiate: jest.fn() }));

const express = require("express");
const bodyParser = require("body-parser");
const request = require("supertest");
const service = require("../src/services/paymentService");

const app = express();
app.use(bodyParser.json());
app.use("/api/payment", require("../src/routes/payments"));
app.use("/api/system", require("../src/routes/system"));

const hostel = { student_roll: "22VV1A0501", student_name: "Test", amount: 100, payment_category: "HOSTEL_FEE", payment_type: "HOSTEL" };
const gateway = { action: "https://epay.sbi.bank.in/secure/AggregatorHostedListener", method: "POST", merchantTxnId: "JNTUGV1", fields: {} };

beforeEach(() => {
  jest.resetAllMocks();
  service.initiate.mockResolvedValue(gateway);
  process.env.PUBLIC_SERVICES = "";
});

async function previewCookie() {
  const res = await request(app).post("/api/system/preview").send({ key: process.env.SERVICE_PREVIEW_KEY });
  expect(res.status).toBe(200);
  return res.headers["set-cookie"].find(c => c.startsWith("epay_preview=")).split(";")[0];
}

test("with no public services, every public form is closed", async () => {
  const services = await request(app).get("/api/system/services");
  expect(services.body).toMatchObject({ open: [], preview: false });
  const res = await request(app).post("/api/payment/initiate").send(hostel);
  expect(res.status).toBe(503);
  expect(res.body.code).toBe("SERVICE_DISABLED");
  expect(service.initiate).not.toHaveBeenCalled();
});

test("a service listed in PUBLIC_SERVICES is open to everyone", async () => {
  process.env.PUBLIC_SERVICES = "hostel_fee, ADMISSION";
  expect((await request(app).get("/api/system/services")).body.open).toEqual(["ADMISSION", "HOSTEL_FEE"]);
  expect((await request(app).post("/api/payment/initiate").send(hostel)).status).toBe(200);
});

test("the preview key opens every service in that browser only", async () => {
  const cookie = await previewCookie();
  const services = await request(app).get("/api/system/services").set("Cookie", cookie);
  expect(services.body.preview).toBe(true);
  expect(services.body.open).toContain("HOSTEL_FEE");
  expect((await request(app).post("/api/payment/initiate").set("Cookie", cookie).send(hostel)).status).toBe(200);
  expect((await request(app).post("/api/payment/initiate").send(hostel)).status).toBe(503);
});

test.each([["wrong key", "not-the-key"], ["missing key", undefined]])("refuses preview with a %s", async (_, key) => {
  const res = await request(app).post("/api/system/preview").send({ key });
  expect(res.status).toBe(403);
  expect(res.headers["set-cookie"]).toBeUndefined();
});

test("a forged preview cookie does not open services", async () => {
  const forged = `epay_preview=${Math.floor(Date.now() / 1000) + 3600}.${"a".repeat(64)}`;
  expect((await request(app).post("/api/payment/initiate").set("Cookie", forged).send(hostel)).status).toBe(503);
});

test("ending preview clears the cookie", async () => {
  const res = await request(app).delete("/api/system/preview");
  expect(res.body.preview).toBe(false);
  expect(res.headers["set-cookie"].join(";")).toMatch(/epay_preview=;/);
});
