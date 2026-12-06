process.env.RECEIPT_SIGNING_KEY = "unit-test-key-with-at-least-32-bytes";
jest.mock("../src/models", () => ({ Payment: { findOne: jest.fn(), update: jest.fn() } }));
jest.mock("epay_nodejs_sdk", () => ({ SBIEPayClient: jest.fn() }));
const { Payment } = require("../src/models");
const { SBIEPayClient } = require("epay_nodejs_sdk");
const service = require("../src/services/paymentService");
const { issueReceipt, canReadReceipt } = require("../src/utils/receiptAccess");
const id = "JNTUGV0123456789abcdef";
const transactionOrders = jest.fn();

beforeEach(() => {
  jest.resetAllMocks();
  SBIEPayClient.mockImplementation(() => ({ order: { transactionOrders } }));
  Payment.findOne.mockResolvedValue({ merchantTxnId: id, status: "PENDING", amount: "250.00" });
  Payment.update.mockResolvedValue([1]);
});

test("receipt permission is bound to the order", () => {
  const res = { cookie: jest.fn() };
  issueReceipt(res, id);
  const [name, token, options] = res.cookie.mock.calls[0];
  expect(options).toMatchObject({ secure: true, httpOnly: true });
  const req = { headers: { cookie: name + "=" + token } };
  expect(canReadReceipt(req, id)).toBe(true);
  expect(canReadReceipt(req, id + "2")).toBe(false);
  expect(canReadReceipt({ headers: {} }, id)).toBe(false);
});

test.each([["other", "250"], [id, "25.00"]])("mismatched inquiry leaves the ledger unchanged", async (orderRefNumber, orderAmount) => {
  transactionOrders.mockResolvedValue({ status: 1, data: [{ orderRefNumber, orderAmount, currency: "INR", orderStatus: "PAID" }] });
  await expect(service.verifyTransactionWithBank(id)).rejects.toThrow();
  expect(Payment.update).not.toHaveBeenCalled();
});

test("matched bank result is applied conditionally", async () => {
  transactionOrders.mockResolvedValue({ status: 1, data: [{ orderRefNumber: id, orderAmount: "250", currency: "INR", orderStatus: "PAID" }] });
  await service.verifyTransactionWithBank(id);
  expect(Payment.update).toHaveBeenCalledWith(expect.objectContaining({ status: "SUCCESS" }), { where: { merchantTxnId: id, status: "PENDING" } });
});

test("a delayed pending inquiry cannot regress a settled payment", async () => {
  Payment.findOne.mockResolvedValue({ status: "SUCCESS", amount: "250.00" });
  transactionOrders.mockResolvedValue({ status: 1, data: [{ orderRefNumber: id, orderAmount: "250", currency: "INR", orderStatus: "PENDING" }] });
  await service.verifyTransactionWithBank(id);
  expect(Payment.update).not.toHaveBeenCalled();
});
