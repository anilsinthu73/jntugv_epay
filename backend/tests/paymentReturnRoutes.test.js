process.env.RECEIPT_SIGNING_KEY = "unit-test-key-with-at-least-32-bytes";

jest.mock("../src/services/paymentService", () => ({
  callback: jest.fn(),
  getPartnerOrder: jest.fn().mockResolvedValue(null),
}));

const express = require("express");
const request = require("supertest");
const paymentService = require("../src/services/paymentService");
const paymentRoutes = require("../src/routes/payments");

const app = express();
app.use(express.urlencoded({ extended: false }));
app.use("/api/payment", paymentRoutes);

const merchantTxnId = "JNTUGV0123456789abcdef";

beforeEach(() => {
  paymentService.callback.mockReset();
  process.env.APP_BASE_URL = "https://pay.example.org";
});

test.each([
  ["/success", "SUCCESS", "/payment/success"],
  ["/success", "FAILED", "/payment/failure"],
  ["/failure", "FAILED", "/payment/failure"],
  ["/failure", "PENDING", "/payment/return"],
])("%s return follows bank-verified %s status", async (route, status, page) => {
  paymentService.callback.mockResolvedValue({ merchantTxnId, status });

  const response = await request(app)
    .post(`/api/payment${route}`)
    .type("form")
    .send({ Response: "bank-response" });

  expect(response.status).toBe(303);
  expect(response.headers.location)
    .toBe(`https://pay.example.org${page}?merchantTxnId=${merchantTxnId}`);
  expect(paymentService.callback).toHaveBeenCalled();
});
