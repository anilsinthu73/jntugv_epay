// SBI transaction statuses and descriptions -> portal status and clearance stage (SBI's clarification, Dec 2026).
process.env.RECEIPT_SIGNING_KEY = "unit-test-key-with-at-least-32-bytes";
jest.mock("../src/models", () => ({
  Payment: { findOne: jest.fn(), update: jest.fn(), create: jest.fn() },
  sequelize: { transaction: jest.fn() },
}));
const { Payment } = require("../src/models");
const service = require("../src/services/paymentService");
const { mapBankStatus, clearanceOf, isKnownStatus, SETTLED_DESCRIPTIONS } = require("../src/utils/sbiStatus");
const id = "JNTUGV0123456789abcdef";

describe("SBI status word -> portal status", () => {
  test.each([
    ["SUCCESS", "SUCCESS"], ["success", "SUCCESS"], ["PAID", "SUCCESS"],
    ["FAIL", "FAILED"], ["FAILED", "FAILED"],
    ["ABORT", "CANCELLED"], ["ABORTED", "CANCELLED"], ["CANCELLED", "CANCELLED"],
    ["PENDING", "PENDING"], ["REFUNDED", "REFUNDED"],
    ["BOOKED", "PENDING"], ["INPROGRESS", "PENDING"], ["IN_PROGRESS", "PENDING"], ["", "PENDING"], [undefined, "PENDING"],
  ])("%s -> %s (unknown words are never treated as paid)", (word, status) => {
    expect(mapBankStatus(word)).toBe(status);
  });
});

test("INPROGRESS (payment still being processed at SBI) is a known word: pending, without a warning", () => {
  expect(isKnownStatus("INPROGRESS")).toBe(true);
  expect(mapBankStatus("INPROGRESS")).toBe("PENDING");
});

test("NEFT/RTGS BOOKED (Transaction Booked) is a known word: pending, without an unrecognised-status warning", () => {
  expect(isKnownStatus("BOOKED")).toBe(true);
  expect(isKnownStatus("booked")).toBe(true);
  expect(mapBankStatus("BOOKED")).toBe("PENDING");
  expect(clearanceOf("PENDING", "Transaction Booked")).toBeNull();
  expect(isKnownStatus("SOMETHING_NEW")).toBe(false);
});

describe("SUCCESS descriptions are clearance stages of a successful payment", () => {
  test.each([
    ["Payment Successful", "SUCCESSFUL", false],
    ["Payment Success", "SUCCESSFUL", false],
    ["Payment In Clearing", "CLEARING", false],
    ["Transaction Hold", "HOLD", false],
    ["Payment Sighted", "SIGHTED", false],
    ["Transaction Settled", "SETTLED", true],
    ["Transaction Paid Out", "PAID_OUT", true],
    [" payment in clearing ", "CLEARING", false],
  ])("SUCCESS + %s -> %s", (description, key, done) => {
    expect(mapBankStatus("SUCCESS")).toBe("SUCCESS");
    expect(clearanceOf("SUCCESS", description)).toMatchObject({ key, done });
  });

  test("an unknown SUCCESS description is shown as it is; other statuses have no stage", () => {
    expect(clearanceOf("SUCCESS", "Something New")).toMatchObject({ key: "OTHER", label: "Something New", done: false });
    expect(clearanceOf("FAILED", "Wrong Source URL")).toBeNull();
    expect(clearanceOf("CANCELLED", "Transaction Aborted")).toBeNull();
    expect(clearanceOf("SUCCESS", null)).toBeNull();
    expect(SETTLED_DESCRIPTIONS).toEqual(["Transaction Settled", "Transaction Paid Out"]);
  });
});

describe("verification", () => {
  beforeEach(() => {
    jest.resetAllMocks();
    Payment.update.mockResolvedValue([1]);
  });
  const reply = (status, description) => ({
    orderRefNumber: id, orderAmount: "250", currency: "INR", orderStatus: status, bankReference: "A1", payMode: "UPI",
    details: { source: "SBI_STATUS_QUERY", bankStatus: status, statusDescription: description },
  });

  test("Payment In Clearing marks a pending order as paid", async () => {
    Payment.findOne.mockResolvedValue({ merchantTxnId: id, status: "PENDING", amount: "250.00" });
    jest.spyOn(service, "queryBankStatus").mockResolvedValue(reply("SUCCESS", "Payment In Clearing"));
    await service.verifyTransactionWithBank(id);
    const [values, options] = Payment.update.mock.calls[0];
    expect(values.status).toBe("SUCCESS");
    expect(JSON.parse(values.gateway_response).statusDescription).toBe("Payment In Clearing");
    expect(options).toEqual({ where: { merchantTxnId: id, status: "PENDING" } });
  });

  test("a paid order's stage moves on when SBI settles it; it stays SUCCESS", async () => {
    Payment.findOne.mockResolvedValue({ merchantTxnId: id, status: "SUCCESS", amount: "250.00", payment_mode: "UPI",
      gateway_response: JSON.stringify({ statusDescription: "Payment In Clearing" }) });
    jest.spyOn(service, "queryBankStatus").mockResolvedValue(reply("SUCCESS", "Transaction Settled"));
    await service.verifyTransactionWithBank(id);
    expect(Payment.update).toHaveBeenCalledTimes(1);
    const [values, options] = Payment.update.mock.calls[0];
    expect(values.status).toBeUndefined();
    expect(JSON.parse(values.gateway_response)).toMatchObject({ bankStatus: "SUCCESS", statusDescription: "Transaction Settled" });
    expect(options).toEqual({ where: { merchantTxnId: id, status: "SUCCESS" } });
  });

  test("an unknown SBI status keeps a pending order pending", async () => {
    Payment.findOne.mockResolvedValue({ merchantTxnId: id, status: "PENDING", amount: "250.00" });
    jest.spyOn(service, "queryBankStatus").mockResolvedValue(reply("BOOKED", "Booked"));
    await service.verifyTransactionWithBank(id);
    for (const [values] of Payment.update.mock.calls) expect(values.status).toBeUndefined();
  });

  test("a status query reply is read by position, even with a status word SBI adds later", async () => {
    const previous = process.env.SBI_MERCHANT_ID;
    process.env.SBI_MERCHANT_ID = "1000356";
    const packet = `1000356|4560849246012|BOOKED|IN|INR|Test User|${id}|300|Booked|SBIT|NA|2026-12-16 10:58:35|NB|NA|1000356|NA^NA||||||||||`;
    const fetchMock = jest.spyOn(global, "fetch").mockResolvedValue({ ok: true, text: async () => packet });
    try {
      service.queryBankStatus.mockRestore?.();
      const row = await service.queryBankStatus(id, "300");
      expect(row).toMatchObject({ orderRefNumber: id, orderStatus: "BOOKED" });
      expect(row.details).toMatchObject({ bankStatus: "BOOKED", statusDescription: "Booked" });
    } finally {
      fetchMock.mockRestore();
      if (previous === undefined) delete process.env.SBI_MERCHANT_ID; else process.env.SBI_MERCHANT_ID = previous;
    }
  });
});
