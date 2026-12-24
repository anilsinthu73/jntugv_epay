// Partner test payments (Rs.1-10) are real SBI payments kept in the payments table, marked is_test,
// and kept apart from real fee payments: never counted as the fee, and shown as tests on receipts.
jest.mock("../src/models", () => ({
  Payment: { findOne: jest.fn(), create: jest.fn(), update: jest.fn() },
  CertificateFeeDetail: { create: jest.fn(), findOne: jest.fn() },
  sequelize: { transaction: jest.fn() },
}));
const { Payment, CertificateFeeDetail, sequelize } = require("../src/models");
const service = require("../src/services/paymentService");
const testMode = require("../src/utils/partnerTestMode");

const certificate = (extra = {}) => ({
  student_roll: "22ZZ1A0501", student_name: "Test Student", email: "s@example.org", mobile: "9876543210",
  course: "BTECH", payment_category: "CERTIFICATE", payment_type: "CERTIFICATE", payment_subtype: "PC", amount: 250, ...extra,
});
const PARTNER = { id: "EXAMS", ref: "EXM-2026-000123", returnUrl: "https://exams.example.org/r" };

beforeEach(() => {
  jest.resetAllMocks();
  process.env.SBI_SETTLEMENT_EXAMS = process.env.SBI_SETTLEMENT_EXAMS || "TESTACCOUNT1";
  sequelize.transaction.mockImplementation(callback => callback({}));
  Payment.create.mockResolvedValue({ transaction_id: 1 });
  Payment.update.mockResolvedValue([0]);
});

describe("marking test orders", () => {
  test("a partner test order is saved with is_test, a production one without", async () => {
    Payment.findOne.mockResolvedValue(null);
    await service.initiatePartner(certificate({ amount: 1, is_test: true, remarks: "[TEST Rs.1 for fee Rs.250] PC" }), PARTNER);
    expect(Payment.create.mock.calls[0][0]).toMatchObject({ amount: 1, is_test: true, partner_id: "EXAMS" });
    await service.initiatePartner(certificate(), PARTNER);
    expect(Payment.create.mock.calls[1][0].is_test).toBe(false);
  });

  test("the portal's own forms can never create a test order", async () => {
    try { await service.initiate(certificate({ is_test: true })); } catch { /* the SBI form step may fail in tests */ }
    expect(Payment.create).toHaveBeenCalledTimes(1);
    expect(Payment.create.mock.calls[0][0].is_test).toBe(false);
  });

  test("a paid test order does not count as paying the application", async () => {
    Payment.findOne.mockResolvedValue(null);
    await service.initiatePartner(certificate(), PARTNER);
    expect(Payment.findOne.mock.calls[0][0].where).toMatchObject({ partner_id: "EXAMS", partner_ref: PARTNER.ref, status: "SUCCESS", is_test: false });
  });
});

describe("receipts", () => {
  test("a test receipt says so and gives the real fee", async () => {
    Payment.findOne.mockResolvedValue({ transaction_id: 1, merchantTxnId: "JNTUGVa1", status: "SUCCESS", amount: "1.00", payment_category: "CERTIFICATE",
      remarks: "[TEST Rs.1 for fee Rs.250] PC", is_test: 1, gateway_response: null });
    CertificateFeeDetail.findOne.mockResolvedValue(null);
    expect(await service.getReceipt("JNTUGVa1")).toMatchObject({ is_test: true, test_fee: 250 });
  });

  test("a real receipt is not marked", async () => {
    Payment.findOne.mockResolvedValue({ transaction_id: 2, merchantTxnId: "JNTUGVa2", status: "SUCCESS", amount: "250.00", payment_category: "CERTIFICATE",
      remarks: null, is_test: 0, gateway_response: null });
    CertificateFeeDetail.findOne.mockResolvedValue(null);
    expect(await service.getReceipt("JNTUGVa2")).toMatchObject({ is_test: false, test_fee: null });
  });
});

describe("helpers", () => {
  test.each([
    [{ is_test: 1 }, true], [{ is_test: true }, true], [{ is_test: 0, remarks: "[TEST Rs.1 for fee Rs.250] x" }, true],
    [{ is_test: 0, remarks: "PC" }, false], [{ remarks: null }, false], [null, false],
  ])("isTest(%p) is %p", (order, expected) => expect(testMode.isTest(order)).toBe(expected));

  test("the real fee is read from the test remarks", () => {
    expect(testMode.testFeeOf("[TEST Rs.1 for fee Rs.15000] 2 subjects")).toBe(15000);
    expect(testMode.testFeeOf("[TEST Rs.2.50 for fee Rs.?] x")).toBeNull();
    expect(testMode.testFeeOf("PC")).toBeNull();
  });
});

describe("pilot roll numbers", () => {
  test("unset means any roll; set means only those, case-insensitive, per partner", () => {
    expect(testMode.testRollAllowed("EXAMS", "22ZZ1A0501", {})).toBe(true);
    const env = { PARTNER_EXAMS_TEST_ROLLS: " 22VV5A1273 ,22vv5a1274" };
    expect(testMode.testRolls("EXAMS", env)).toEqual(["22VV5A1273", "22VV5A1274"]);
    expect(testMode.testRollAllowed("EXAMS", "22vv5a1273", env)).toBe(true);
    expect(testMode.testRollAllowed("EXAMS", " 22VV5A1274 ", env)).toBe(true);
    expect(testMode.testRollAllowed("EXAMS", "22ZZ1A0501", env)).toBe(false);
    expect(testMode.testRollAllowed("EXAMS", undefined, env)).toBe(false);
    expect(testMode.testRollAllowed("SPLSUPPLE", "22ZZ1A0501", env)).toBe(true);
  });
});
