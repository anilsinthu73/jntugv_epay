process.env.RECEIPT_SIGNING_KEY = "unit-test-key-with-at-least-32-bytes";
jest.mock("../src/models", () => ({
  Payment: { findOne: jest.fn(), update: jest.fn(), create: jest.fn() },
  sequelize: { transaction: jest.fn() },
}));
jest.mock("epay_nodejs_sdk", () => ({ SBIEPayClient: jest.fn() }));
const { Payment, sequelize } = require("../src/models");
const { SBIEPayClient } = require("epay_nodejs_sdk");
const service = require("../src/services/paymentService");
const { issueReceipt, canReadReceipt } = require("../src/utils/receiptAccess");
const id = "JNTUGV0123456789abcdef";
const transactionOrders = jest.fn();

beforeEach(() => {
  jest.resetAllMocks();
  SBIEPayClient.mockImplementation(() => ({ order: { transactionOrders } }));
  sequelize.transaction.mockImplementation(callback => callback({}));
  Payment.create.mockResolvedValue({ transaction_id: 1 });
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

test("SBI initiation uses distinct backend success and failure return URLs", async () => {
  const envKeys = [
    "SBI_MERCHANT_ID",
    "SBI_ENCRYPTION_KEY_BASE64",
    "RETURN_URL",
    "SBI_SETTLEMENT_OTHER",
  ];
  const previousEnv = Object.fromEntries(envKeys.map(key => [key, process.env[key]]));
  process.env.SBI_MERCHANT_ID = "test-merchant";
  process.env.SBI_ENCRYPTION_KEY_BASE64 = "0123456789abcdef";
  process.env.RETURN_URL = "https://pay.example.org/api/payment/return";
  process.env.SBI_SETTLEMENT_OTHER = "TESTSETTLEMENT";

  try {
    const hostedForm = await service.initiate({
      payment_category: "OTHER_FEE",
      student_roll: "TEST001",
      student_name: "Test Student",
      amount: 50,
    });
    expect(Object.keys(hostedForm.fields).sort()).toEqual(
      ["EncryptTrans", "MultiAccountInstructionDtls", "merchIdVal"].sort(),
    );
    expect(hostedForm.fields.merchIdVal).toBe("test-merchant");
    const SBIChecksum = require("../src/utils/encryptor");
    const request = new SBIChecksum().decrypt(
      hostedForm.fields.EncryptTrans,
      process.env.SBI_ENCRYPTION_KEY_BASE64,
    ).split("|");

    expect(request[6]).toBe("https://pay.example.org/api/payment/success");
    expect(request[7]).toBe("https://pay.example.org/api/payment/failure");
  } finally {
    for (const key of envKeys) {
      if (previousEnv[key] === undefined) delete process.env[key];
      else process.env[key] = previousEnv[key];
    }
  }
});

test("SBI_SEND_MULTI_ACCOUNT=false posts only EncryptTrans and merchIdVal", async () => {
  const keys = ["SBI_MERCHANT_ID", "SBI_ENCRYPTION_KEY_BASE64", "RETURN_URL", "SBI_SETTLEMENT_OTHER", "SBI_SEND_MULTI_ACCOUNT"];
  const previous = Object.fromEntries(keys.map(k => [k, process.env[k]]));
  Object.assign(process.env, {
    SBI_MERCHANT_ID: "test-merchant",
    SBI_ENCRYPTION_KEY_BASE64: "0123456789abcdef",
    RETURN_URL: "https://pay.example.org/api/payment/return",
    SBI_SETTLEMENT_OTHER: "TESTSETTLEMENT",
    SBI_SEND_MULTI_ACCOUNT: "false",
  });
  try {
    const form = await service.initiate({ payment_category: "OTHER_FEE", student_roll: "T1", student_name: "Test", amount: 50 });
    expect(Object.keys(form.fields).sort()).toEqual(["EncryptTrans", "merchIdVal"]);
  } finally {
    for (const k of keys) previous[k] === undefined ? delete process.env[k] : (process.env[k] = previous[k]);
  }
});

test("double-verification response uses the merchant order number field and still confirms with SBI", async () => {
  const merchantId = "1000356";
  const previousMerchantId = process.env.SBI_MERCHANT_ID;
  process.env.SBI_MERCHANT_ID = merchantId;
  Payment.findOne
    .mockResolvedValueOnce({ merchantTxnId: id, status: "PENDING", amount: "250.00" })
    .mockResolvedValueOnce({ merchantTxnId: id, status: "SUCCESS", amount: "250.00" });
  transactionOrders.mockResolvedValue({
    status: 1,
    data: [{
      orderRefNumber: id,
      orderAmount: "250",
      currency: "INR",
      merchantId,
      orderStatus: "SUCCESS",
      paymentInfo: { paymentRefNumber: "198949" },
    }],
  });

  const response = [
    merchantId, "4560849246012", "SUCCESS", "IN", "INR", "Test User", id,
    "250", "Payment Successful", "SBIT", "198949", "2026-06-19 10:58:35",
    "NB", "10003562026061908848", merchantId, "8.50^1.53",
    "", "", "", "", "", "", "", "", "", "",
  ].join("|");

  try {
    const result = await service.callback({ Response: response });
    expect(transactionOrders).toHaveBeenCalledWith({ orderRefNumber: id });
    expect(result).toMatchObject({ merchantTxnId: id, status: "SUCCESS" });
    expect(Payment.update).toHaveBeenCalledWith(
      expect.objectContaining({ status: "SUCCESS" }),
      { where: { merchantTxnId: id, status: "PENDING" } },
    );
  } finally {
    if (previousMerchantId === undefined) delete process.env.SBI_MERCHANT_ID;
    else process.env.SBI_MERCHANT_ID = previousMerchantId;
  }
});

test("a successful double-verification packet cannot override a pending SBI inquiry", async () => {
  const merchantId = "1000356";
  const previousMerchantId = process.env.SBI_MERCHANT_ID;
  process.env.SBI_MERCHANT_ID = merchantId;
  transactionOrders.mockResolvedValue({
    status: 1,
    data: [{
      orderRefNumber: id,
      orderAmount: "250",
      currency: "INR",
      merchantId,
      orderStatus: "PENDING",
    }],
  });

  const response = [
    merchantId, "4560849246012", "SUCCESS", "IN", "INR", "Test User", id,
    "250", "Payment Successful", "SBIT", "198949", "2026-06-19 10:58:35",
    "NB", "10003562026061908848", merchantId, "8.50^1.53",
    "", "", "", "", "", "", "", "", "", "",
  ].join("|");

  try {
    const result = await service.callback({ Response: response });
    expect(result).toMatchObject({ merchantTxnId: id, status: "PENDING" });
    expect(Payment.update).not.toHaveBeenCalled();
  } finally {
    if (previousMerchantId === undefined) delete process.env.SBI_MERCHANT_ID;
    else process.env.SBI_MERCHANT_ID = previousMerchantId;
  }
});

test("a delayed pending inquiry cannot regress a settled payment", async () => {
  Payment.findOne.mockResolvedValue({ status: "SUCCESS", amount: "250.00" });
  transactionOrders.mockResolvedValue({ status: 1, data: [{ orderRefNumber: id, orderAmount: "250", currency: "INR", orderStatus: "PENDING" }] });
  await service.verifyTransactionWithBank(id);
  expect(Payment.update).not.toHaveBeenCalled();
});
