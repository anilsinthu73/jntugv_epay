process.env.RECEIPT_SIGNING_KEY = "unit-test-key-with-at-least-32-bytes";
jest.mock("../src/models", () => ({
  Payment: { findOne: jest.fn(), update: jest.fn(), create: jest.fn() },
  sequelize: { transaction: jest.fn() },
}));
const { Payment, sequelize } = require("../src/models");
const service = require("../src/services/paymentService");
const { issueReceipt, canReadReceipt } = require("../src/utils/receiptAccess");
const id = "JNTUGV0123456789abcdef";
const bankQuery = jest.fn();

beforeEach(() => {
  jest.resetAllMocks();
  jest.spyOn(service, "queryBankStatus").mockImplementation((...args) => bankQuery(...args));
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
  bankQuery.mockResolvedValue({ orderRefNumber, orderAmount, currency: "INR", orderStatus: "PAID" });
  await expect(service.verifyTransactionWithBank(id)).rejects.toThrow();
  expect(Payment.update).not.toHaveBeenCalled();
});

test("matched bank result is applied conditionally", async () => {
  bankQuery.mockResolvedValue({ orderRefNumber: id, orderAmount: "250", currency: "INR", orderStatus: "PAID" });
  await service.verifyTransactionWithBank(id);
  expect(Payment.update).toHaveBeenCalledWith(expect.objectContaining({ status: "SUCCESS" }), { where: { merchantTxnId: id, status: "PENDING" } });
});

test("SBI initiation uses distinct backend success and failure return URLs", async () => {
  const envKeys = [
    "SBI_MERCHANT_ID",
    "SBI_ENCRYPTION_KEY",
    "RETURN_URL",
    "SBI_SETTLEMENT_OTHER",
  ];
  const previousEnv = Object.fromEntries(envKeys.map(key => [key, process.env[key]]));
  process.env.SBI_MERCHANT_ID = "test-merchant";
  process.env.SBI_ENCRYPTION_KEY = "0123456789abcdef";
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
      process.env.SBI_ENCRYPTION_KEY,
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
  const keys = ["SBI_MERCHANT_ID", "SBI_ENCRYPTION_KEY", "RETURN_URL", "SBI_SETTLEMENT_OTHER", "SBI_SEND_MULTI_ACCOUNT"];
  const previous = Object.fromEntries(keys.map(k => [k, process.env[k]]));
  Object.assign(process.env, {
    SBI_MERCHANT_ID: "test-merchant",
    SBI_ENCRYPTION_KEY: "0123456789abcdef",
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
  bankQuery.mockResolvedValue({
      orderRefNumber: id,
      orderAmount: "250",
      currency: "INR",
      merchantId,
      orderStatus: "SUCCESS",
      bankReference: "4560849246012",
    });

  const response = [
    merchantId, "4560849246012", "SUCCESS", "IN", "INR", "Test User", id,
    "250", "Payment Successful", "SBIT", "198949", "2026-06-19 10:58:35",
    "NB", "10003562026061908848", merchantId, "8.50^1.53",
    "", "", "", "", "", "", "", "", "", "",
  ].join("|");

  try {
    const result = await service.callback({ Response: response });
    expect(bankQuery).toHaveBeenCalledWith(id, "250.00");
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
  bankQuery.mockResolvedValue({
      orderRefNumber: id,
      orderAmount: "250",
      currency: "INR",
      merchantId,
      orderStatus: "PENDING",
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
  bankQuery.mockResolvedValue({ orderRefNumber: id, orderAmount: "250", currency: "INR", orderStatus: "PENDING" });
  await service.verifyTransactionWithBank(id);
  expect(Payment.update).not.toHaveBeenCalled();
});

test("SBI status query sends the documented queryRequest and parses the reply packet", async () => {
  const previous = { mid: process.env.SBI_MERCHANT_ID, agg: process.env.SBI_AGGREGATOR_ID };
  process.env.SBI_MERCHANT_ID = "1000356";
  process.env.SBI_AGGREGATOR_ID = "SBIEPAY";
  const packet = `1000356|4560849246012|SUCCESS|IN|INR|Test User|${id}|300|Payment Successful|SBIT|198949|2026-06-19 10:58:35|NB|10003562026061908848|1000356|8.50^1.53||||||||||`;
  const fetchMock = jest.spyOn(global, "fetch").mockResolvedValue({ ok: true, text: async () => packet + "\n" });
  try {
    service.queryBankStatus.mockRestore?.();
    const row = await service.queryBankStatus(id, "300");
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://epay.sbi.bank.in/payagg/statusQuery/getStatusQuery");
    expect(Object.fromEntries(init.body)).toEqual({ queryRequest: `|1000356|${id}|300.00`, aggregatorId: "SBIEPAY", merchantId: "1000356" });
    expect(row).toMatchObject({ orderRefNumber: id, orderAmount: "300", currency: "INR", merchantId: "1000356", orderStatus: "SUCCESS", bankReference: "4560849246012", payMode: "NB" });
    expect(row.details).toEqual({
      source: "SBI_STATUS_QUERY", sbiReference: "4560849246012", bankStatus: "SUCCESS", statusDescription: "Payment Successful", payMode: "NB",
      bankCode: "SBIT", bankReferenceNumber: "198949", transactionDate: "2026-06-19 10:58:35", cin: "10003562026061908848",
      serviceCharge: "8.50", gst: "1.53", totalCharges: "10.03",
    });
    expect(JSON.stringify(row.details)).not.toContain("Test User");
  } finally {
    fetchMock.mockRestore();
    process.env.SBI_MERCHANT_ID = previous.mid;
    process.env.SBI_AGGREGATOR_ID = previous.agg;
    if (previous.mid === undefined) delete process.env.SBI_MERCHANT_ID;
    if (previous.agg === undefined) delete process.env.SBI_AGGREGATOR_ID;
  }
});

test("an unrecognised SBI status reply is rejected", async () => {
  const fetchMock = jest.spyOn(global, "fetch").mockResolvedValue({ ok: true, text: async () => "<html>error</html>" });
  try {
    service.queryBankStatus.mockRestore?.();
    await expect(service.queryBankStatus(id, "300")).rejects.toThrow("Unrecognised");
  } finally { fetchMock.mockRestore(); }
});

test("verification stores the payment mode and bank references on the order", async () => {
  bankQuery.mockResolvedValue({
    orderRefNumber: id, orderAmount: "250", currency: "INR", orderStatus: "SUCCESS", bankReference: "5386708540212", payMode: "UPI",
    details: { source: "SBI_STATUS_QUERY", sbiReference: "5386708540212", payMode: "UPI", bankReferenceNumber: "693266219974" },
  });
  await service.verifyTransactionWithBank(id);
  const [values, options] = Payment.update.mock.calls[0];
  expect(values).toMatchObject({ status: "SUCCESS", bankTxnId: "5386708540212", payment_mode: "UPI" });
  expect(JSON.parse(values.gateway_response)).toMatchObject({ payMode: "UPI", bankReferenceNumber: "693266219974" });
  expect(options).toEqual({ where: { merchantTxnId: id, status: "PENDING" } });
});

test("an already-settled order without bank details gets them filled in, status unchanged", async () => {
  Payment.findOne.mockResolvedValue({ merchantTxnId: id, status: "SUCCESS", amount: "250.00", payment_mode: null });
  bankQuery.mockResolvedValue({
    orderRefNumber: id, orderAmount: "250", currency: "INR", orderStatus: "SUCCESS", payMode: "DC",
    details: { source: "SBI_STATUS_QUERY", payMode: "DC" },
  });
  await service.verifyTransactionWithBank(id);
  const [values, options] = Payment.update.mock.calls[0];
  expect(values.status).toBeUndefined();
  expect(values.payment_mode).toBe("DC");
  expect(options).toEqual({ where: { merchantTxnId: id, status: "SUCCESS" } });
});

test("the receipt never asks the database for Aadhaar, DOB or address", async () => {
  const db = require("../src/models");
  db.AdmissionFeeDetail = { findOne: jest.fn().mockResolvedValue({ course: "BTECH" }) };
  Payment.findOne.mockResolvedValue({ transaction_id: 7, merchantTxnId: id, payment_category: "ADMISSION", gateway_response: "not json" });
  const receipt = await service.getReceipt(id);
  const attributes = db.AdmissionFeeDetail.findOne.mock.calls[0][0].attributes;
  expect(attributes).not.toEqual(expect.arrayContaining(["aadhar"]));
  expect(attributes).not.toContain("dob");
  expect(attributes).not.toContain("address");
  expect(receipt).toMatchObject({ bank: null, detail: { course: "BTECH" } });
  expect(receipt).not.toHaveProperty("transaction_id");
  expect(receipt).not.toHaveProperty("gateway_response");
});
