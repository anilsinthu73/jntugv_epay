// Cancelled, expired and abandoned payments (docs/payment-lifecycle-policy.md).
process.env.RECEIPT_SIGNING_KEY = "unit-test-key-with-at-least-32-bytes";
jest.mock("../src/models", () => ({
  Payment: { findOne: jest.fn(), findAll: jest.fn(), update: jest.fn(), create: jest.fn(), count: jest.fn(), destroy: jest.fn() },
  CertificateFeeDetail: { destroy: jest.fn() },
  sequelize: { transaction: jest.fn() },
}));
const { Payment, CertificateFeeDetail, sequelize } = require("../src/models");
const service = require("../src/services/paymentService");
const sweep = require("../src/services/paymentSweep");

const id = "JNTUGV0123456789abcdef";
const bankQuery = jest.fn();
const bankSays = orderStatus => bankQuery.mockResolvedValue({ orderRefNumber: id, orderAmount: "7500", currency: "INR", orderStatus });
const order = status => ({ merchantTxnId: id, status, amount: "7500.00", partner_id: "SPLSUPPLE" });
const NOW = Date.parse("2026-12-15T12:00:00Z");
const ENV = { PAYMENT_SWEEP_PAUSE_MS: "0", PAYMENT_CLEARANCE_DAYS: "off" }; // settlement follow-up has its own test

beforeEach(() => {
  jest.resetAllMocks();
  jest.spyOn(service, "queryBankStatus").mockImplementation((...args) => bankQuery(...args));
  sequelize.transaction.mockImplementation(callback => callback({}));
  Payment.update.mockResolvedValue([1]);
  Payment.count.mockResolvedValue(0);
  Payment.findAll.mockResolvedValue([]);
});

describe("bank status rules", () => {
  test.each(["ABORT", "ABORTED", "CANCELLED"])("SBI %s means the payer cancelled", async sbi => {
    Payment.findOne.mockResolvedValue(order("INITIATED"));
    bankSays(sbi);
    await service.verifyTransactionWithBank(id);
    expect(Payment.update).toHaveBeenCalledWith(expect.objectContaining({ status: "CANCELLED" }), { where: { merchantTxnId: id, status: "INITIATED" } });
  });

  test("no record at SBI leaves the order unchanged and says so", async () => {
    Payment.findOne.mockResolvedValue(order("INITIATED"));
    bankQuery.mockResolvedValue({ orderRefNumber: id, notFound: true });
    await expect(service.verifyTransactionWithBank(id)).resolves.toMatchObject({ status: "INITIATED", bankRecord: false });
    expect(Payment.update).not.toHaveBeenCalled();
  });

  test.each(["CANCELLED", "EXPIRED", "FAILED"])("a %s order still becomes SUCCESS if SBI later confirms payment", async status => {
    Payment.findOne.mockResolvedValue(order(status));
    bankSays("SUCCESS");
    await service.verifyTransactionWithBank(id);
    expect(Payment.update).toHaveBeenCalledWith(expect.objectContaining({ status: "SUCCESS" }), { where: { merchantTxnId: id, status } });
  });

  test.each([["CANCELLED", "FAIL"], ["EXPIRED", "PENDING"], ["FAILED", "ABORTED"]])("a %s order is not changed by SBI %s", async (status, sbi) => {
    Payment.findOne.mockResolvedValue(order(status));
    bankSays(sbi);
    await service.verifyTransactionWithBank(id);
    expect(Payment.update).not.toHaveBeenCalledWith(expect.objectContaining({ status: expect.anything() }), expect.anything());
  });

  test("SBI's No Records Found packet is recognised", async () => {
    process.env.SBI_MERCHANT_ID = "1000356";
    service.queryBankStatus.mockRestore();
    const packet = `1000356|NA|No Records Found|NA|NA|NA|${id}|NA|No Records Found|NA|NA|NA|NA|NA|1000356|0.00^0.00||||||||||`;
    global.fetch = jest.fn().mockResolvedValue({ ok: true, text: async () => packet });
    await expect(service.queryBankStatus(id, "7500")).resolves.toEqual({ orderRefNumber: id, notFound: true });
    global.fetch = jest.fn().mockResolvedValue({ ok: true, text: async () => packet.replace(id, "JNTUGVother") });
    await expect(service.queryBankStatus(id, "7500")).rejects.toThrow();
  });

  test("a dropped connection to SBI is tried once more; twice unreachable is reported as SBI_UNREACHABLE", async () => {
    process.env.SBI_MERCHANT_ID = "1000356";
    service.queryBankStatus.mockRestore?.();
    service._retryPauseMs = 0;
    const packet = `1000356|NA|No Records Found|NA|NA|NA|${id}|NA|No Records Found|NA|NA|NA|NA|NA|1000356|0.00^0.00||||||||||`;
    const dropped = Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNRESET" } });
    global.fetch = jest.fn().mockRejectedValueOnce(dropped).mockResolvedValueOnce({ ok: true, text: async () => packet });
    await expect(service.queryBankStatus(id, "7500")).resolves.toEqual({ orderRefNumber: id, notFound: true });
    expect(global.fetch).toHaveBeenCalledTimes(2);
    global.fetch = jest.fn().mockRejectedValue(dropped);
    await expect(service.queryBankStatus(id, "7500")).rejects.toMatchObject({ code: "SBI_UNREACHABLE" });
    expect(global.fetch).toHaveBeenCalledTimes(2);
    const timeout = Object.assign(new Error("timed out"), { name: "TimeoutError" });
    global.fetch = jest.fn().mockRejectedValue(timeout);
    await expect(service.queryBankStatus(id, "7500")).rejects.toMatchObject({ name: "TimeoutError" });
    expect(global.fetch).toHaveBeenCalledTimes(1); // a 20-second timeout is not repeated
  });
});

describe("cancel on the payment page", () => {
  test("an order SBI has never seen is cancelled", async () => {
    Payment.findOne.mockResolvedValueOnce(order("INITIATED")).mockResolvedValueOnce(order("INITIATED"))
      .mockResolvedValue(order("CANCELLED"));
    bankQuery.mockResolvedValue({ orderRefNumber: id, notFound: true });
    await expect(service.cancelOrder(id)).resolves.toMatchObject({ status: "CANCELLED" });
    expect(Payment.update).toHaveBeenCalledWith({ status: "CANCELLED" }, { where: { merchantTxnId: id, status: "INITIATED" } });
  });

  test("an order already paid at SBI (another tab) is not cancelled", async () => {
    Payment.findOne.mockResolvedValueOnce(order("INITIATED")).mockResolvedValueOnce(order("INITIATED"))
      .mockResolvedValue(order("SUCCESS"));
    bankSays("SUCCESS");
    await expect(service.cancelOrder(id)).resolves.toMatchObject({ status: "SUCCESS" });
    expect(Payment.update).not.toHaveBeenCalledWith({ status: "CANCELLED" }, expect.anything());
  });

  test("SBI unreachable: the order is still cancelled (a later SUCCESS overrides it)", async () => {
    Payment.findOne.mockResolvedValueOnce(order("INITIATED")).mockResolvedValueOnce(order("INITIATED"))
      .mockResolvedValue(order("CANCELLED"));
    bankQuery.mockRejectedValue(new Error("timeout"));
    await expect(service.cancelOrder(id)).resolves.toMatchObject({ status: "CANCELLED" });
  });

  test("closed or non-partner orders are left alone", async () => {
    Payment.findOne.mockResolvedValue(order("SUCCESS"));
    await expect(service.cancelOrder(id)).resolves.toMatchObject({ status: "SUCCESS" });
    Payment.findOne.mockResolvedValue({ ...order("INITIATED"), partner_id: null });
    await expect(service.cancelOrder(id)).resolves.toBeNull();
    expect(Payment.update).not.toHaveBeenCalled();
  });
});

describe("new link for the same application", () => {
  test("earlier unpaid links of the application are cancelled", async () => {
    Payment.findOne.mockResolvedValue(null);
    Payment.create.mockResolvedValue({ transaction_id: 1 });
    process.env.SBI_SETTLEMENT_EXAMS = process.env.SBI_SETTLEMENT_EXAMS || "TESTACCOUNT";
    const data = { payment_category: "SPECIAL_SUPPLEMENTARY", amount: 7500, student_roll: "22VV1D5801", student_name: "T" };
    const { merchantTxnId } = await service.initiatePartner(data, { id: "SPLSUPPLE", ref: "SPL-1", returnUrl: "https://x" });
    const [values, { where }] = Payment.update.mock.calls[0];
    expect(values).toEqual({ status: "CANCELLED" });
    expect(where).toMatchObject({ partner_id: "SPLSUPPLE", partner_ref: "SPL-1", status: "INITIATED" });
    expect(Object.getOwnPropertySymbols(where.merchantTxnId).map(s => where.merchantTxnId[s])).toEqual([merchantTxnId]);
  });
});

describe("sweep", () => {
  const verify = () => jest.spyOn(service, "verifyTransactionWithBank");

  test("abandoned orders SBI never saw are expired; SBI results are applied; errors are retried later", async () => {
    Payment.findAll.mockResolvedValueOnce([
      { merchantTxnId: "JNTUGVa", status: "INITIATED" },
      { merchantTxnId: "JNTUGVb", status: "INITIATED" },
      { merchantTxnId: "JNTUGVc", status: "INITIATED" },
    ]);
    verify()
      .mockResolvedValueOnce({ merchantTxnId: "JNTUGVa", status: "INITIATED", bankRecord: false })
      .mockResolvedValueOnce({ merchantTxnId: "JNTUGVb", status: "SUCCESS" })
      .mockRejectedValueOnce(new Error("SBI down"));
    const counts = await sweep.runOnce({ now: NOW, env: ENV });
    expect(counts).toMatchObject({ checked: 3, expired: 1, updated: 1, errors: 1 });
    expect(Payment.update).toHaveBeenCalledTimes(1);
    expect(Payment.update).toHaveBeenCalledWith({ status: "EXPIRED" }, { where: { merchantTxnId: "JNTUGVa", status: "INITIATED" } });

    // The next run skips the order that just failed, for an hour.
    await sweep.runOnce({ now: NOW + 5 * 60000, env: ENV });
    const where = Payment.findAll.mock.calls[1][0].where;
    expect(Object.getOwnPropertySymbols(where.merchantTxnId).map(s => where.merchantTxnId[s])).toEqual([["JNTUGVc"]]);
  });

  test("only orders past the checkout window are picked, oldest first, in small batches", async () => {
    await sweep.runOnce({ now: NOW + 3 * 3600000, env: { ...ENV, PAYMENT_SWEEP_BATCH: "10", PAYMENT_OPEN_MINUTES: "5" } });
    const query = Payment.findAll.mock.calls[0][0];
    expect(query.limit).toBe(10);
    expect(query.order).toEqual([["createdAt", "ASC"]]);
    const [initiated, pending] = Object.getOwnPropertySymbols(query.where).map(s => query.where[s])[0];
    const cutoff = NOW + 3 * 3600000 - 20 * 60000; // never less than 20 minutes, whatever the setting
    expect(initiated.status).toBe("INITIATED");
    expect(Object.getOwnPropertySymbols(initiated.createdAt).map(s => initiated.createdAt[s].getTime())).toEqual([cutoff]);
    expect(pending.status).toBe("PENDING");
  });

  test("paid orders are followed until SBI settles them, every 2 hours, and stay SUCCESS", async () => {
    const env = { PAYMENT_SWEEP_PAUSE_MS: "0" };
    Payment.findAll.mockResolvedValueOnce([]).mockResolvedValueOnce([{ merchantTxnId: "JNTUGVpaid", status: "SUCCESS" }]);
    verify().mockResolvedValueOnce({ merchantTxnId: "JNTUGVpaid", status: "SUCCESS" });
    const counts = await sweep.runOnce({ now: NOW, env });
    expect(counts).toMatchObject({ checked: 1, clearance: 1, updated: 0, errors: 0 });
    const q = Payment.findAll.mock.calls[1][0];
    expect(q.where.status).toBe("SUCCESS");
    const sym = Object.getOwnPropertySymbols;
    expect(sym(q.where.createdAt).map(s => q.where.createdAt[s].getTime())).toEqual([NOW - 10 * 86400000]);
    expect(sym(q.where.updatedAt).map(s => q.where.updatedAt[s].getTime())).toEqual([NOW - 2 * 3600000]);
    const sql = sym(q.where).map(s => q.where[s])[0][0].val;
    expect(sql).toMatch(/NOT IN \('Transaction Paid Out'\)$/); // "Transaction Settled" is followed until paid out
    expect(Payment.update).not.toHaveBeenCalled();
  });

  test("nothing is deleted unless a retention period is set, and then only abandoned orders without an ATRN", async () => {
    await sweep.runOnce({ now: NOW, env: ENV });
    expect(Payment.destroy).not.toHaveBeenCalled();

    Payment.findAll.mockResolvedValueOnce([]).mockResolvedValueOnce([{ transaction_id: 7 }, { transaction_id: 9 }]);
    Payment.destroy.mockResolvedValue(2);
    const counts = await sweep.runOnce({ now: NOW, env: { ...ENV, ABANDONED_ORDER_RETENTION_DAYS: "10" } });
    expect(counts.purged).toBe(2);
    const purgeQuery = Payment.findAll.mock.calls[2][0].where;
    expect(purgeQuery.bankTxnId).toBeNull();
    const cutoff = Object.getOwnPropertySymbols(purgeQuery.updatedAt).map(s => purgeQuery.updatedAt[s].getTime())[0];
    expect(cutoff).toBe(NOW - 30 * 86400000); // at least 30 days, whatever the setting
    expect(CertificateFeeDetail.destroy).toHaveBeenCalled();
    expect(Payment.destroy.mock.calls[0][0].where.bankTxnId).toBeNull();
  });
});
