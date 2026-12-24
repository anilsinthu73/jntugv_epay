// Server-to-server notification of final partner results, with retries (services/partnerNotify.js).
jest.mock("../src/models", () => ({
  Payment: { findAll: jest.fn(), findOne: jest.fn() },
  PartnerNotification: { findAll: jest.fn(), bulkCreate: jest.fn() },
}));
jest.mock("../src/utils/partnerAuth", () => {
  const actual = jest.requireActual("../src/utils/partnerAuth");
  return { ...actual, partnerConfig: jest.fn(id => ({ id, keys: {} })), sealForPartner: jest.fn(async () => "JWE.SEALED") };
});
const db = require("../src/models");
const auth = require("../src/utils/partnerAuth");
const notify = require("../src/services/partnerNotify");

const ENV = { PARTNER_EXAMS_NOTIFY_URL: "https://exams.example.org/api/epay/notify" };
const NOW = Date.parse("2026-12-24T10:00:00Z");
const order = (status = "SUCCESS") => ({ merchantTxnId: "JNTUGVabc", partner_id: "EXAMS", partner_ref: "EXM-1", status, amount: "650.00",
  bankTxnId: "ATRN1", payment_mode: "UPI", gateway_response: null, remarks: null, is_test: 0, updatedAt: new Date(NOW) });
const note = (extra = {}) => {
  const n = { id: 7, merchantTxnId: "JNTUGVabc", partner_id: "EXAMS", order_status: "SUCCESS", attempts: 0, ...extra };
  n.update = jest.fn(async v => Object.assign(n, v));
  return n;
};

beforeEach(() => {
  jest.clearAllMocks();
  db.PartnerNotification.findAll.mockResolvedValue([]);
  db.Payment.findAll.mockResolvedValue([]);
});

describe("notification address", () => {
  test("HTTPS only, no credentials; unset means off", () => {
    expect(auth.notifyUrl({ id: "EXAMS" }, ENV)).toBe("https://exams.example.org/api/epay/notify");
    expect(auth.notifyUrl({ id: "EXAMS" }, { PARTNER_EXAMS_NOTIFY_URL: "http://exams.example.org/n" })).toBeNull();
    expect(auth.notifyUrl({ id: "EXAMS" }, { PARTNER_EXAMS_NOTIFY_URL: "https://u:p@exams.example.org/n" })).toBeNull();
    expect(auth.notifyUrl({ id: "EXAMS" }, { PARTNER_EXAMS_NOTIFY_URL: "not a url" })).toBeNull();
    expect(auth.notifyUrl({ id: "EXAMS" }, {})).toBeNull();
    expect(notify.enabledPartners(ENV)).toEqual({ EXAMS: "https://exams.example.org/api/epay/notify" });
  });
});

describe("queueing", () => {
  test("recent final orders of enabled partners are queued once per status", async () => {
    db.Payment.findAll.mockResolvedValue([order("SUCCESS"), { ...order("FAILED"), merchantTxnId: "JNTUGVdef" }]);
    db.PartnerNotification.findAll.mockResolvedValueOnce([{ merchantTxnId: "JNTUGVabc", order_status: "SUCCESS" }]);
    expect(await notify.enqueue({ now: NOW, env: ENV })).toBe(1);
    const [rows] = db.PartnerNotification.bulkCreate.mock.calls[0];
    expect(rows).toEqual([{ merchantTxnId: "JNTUGVdef", partner_id: "EXAMS", order_status: "FAILED", next_attempt_at: new Date(NOW) }]);
    const { where } = db.Payment.findAll.mock.calls[0][0];
    const values = o => Object.getOwnPropertySymbols(o).map(s => o[s])[0];
    expect(values(where.partner_id)).toEqual(["EXAMS"]);
    expect(values(where.status)).toEqual(["SUCCESS", "FAILED", "EXPIRED"]);
  });

  test("nothing is queued when no partner has a notification address", async () => {
    expect(await notify.enqueue({ now: NOW, env: {} })).toBe(0);
    expect(db.Payment.findAll).not.toHaveBeenCalled();
  });
});

describe("delivery", () => {
  test("a 2xx answer marks it delivered; the body is the sealed result, posted as application/jose", async () => {
    db.Payment.findOne.mockResolvedValue(order());
    const fetchImpl = jest.fn().mockResolvedValue({ status: 200 });
    const n = note();
    expect(await notify.deliver(n, { now: NOW, env: ENV, fetchImpl })).toBe("delivered");
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("https://exams.example.org/api/epay/notify");
    expect(init).toMatchObject({ method: "POST", body: "JWE.SEALED", redirect: "manual" });
    expect(init.headers).toMatchObject({ "Content-Type": "application/jose", "X-Partner-Notification-Id": "7" });
    const [, purpose, { data }] = auth.sealForPartner.mock.calls[0];
    expect(purpose).toBe("notification");
    expect(data).toMatchObject({ merchantTxnId: "JNTUGVabc", partner_ref: "EXM-1", status: "SUCCESS", amount: "650.00", atrn: "ATRN1" });
    expect(n.update).toHaveBeenCalledWith(expect.objectContaining({ attempts: 1, delivered_at: new Date(NOW) }));
  });

  test.each([[{ status: 500 }], [{ status: 302 }], [null]])("a failure (%p) is retried on the backoff schedule", async answer => {
    db.Payment.findOne.mockResolvedValue(order());
    const fetchImpl = answer ? jest.fn().mockResolvedValue(answer) : jest.fn().mockRejectedValue(Object.assign(new Error("x"), { code: "ECONNREFUSED" }));
    const n = note({ attempts: 2 });
    expect(await notify.deliver(n, { now: NOW, env: ENV, fetchImpl })).toBe("retry");
    expect(n.update).toHaveBeenCalledWith(expect.objectContaining({ attempts: 3, next_attempt_at: new Date(NOW + 15 * 60000) }));
    expect(n.delivered_at).toBeUndefined();
  });

  test("after the last retry it is given up", async () => {
    db.Payment.findOne.mockResolvedValue(order());
    const n = note({ attempts: notify.RETRY_MINUTES.length });
    expect(await notify.deliver(n, { now: NOW, env: ENV, fetchImpl: jest.fn().mockResolvedValue({ status: 503 }) })).toBe("gave_up");
    expect(n.update).toHaveBeenCalledWith(expect.objectContaining({ gave_up_at: new Date(NOW), last_error: "HTTP 503" }));
  });

  test("an order whose status changed is not sent under its old status", async () => {
    db.Payment.findOne.mockResolvedValue(order("SUCCESS"));
    const fetchImpl = jest.fn();
    const n = note({ order_status: "EXPIRED" });
    expect(await notify.deliver(n, { now: NOW, env: ENV, fetchImpl })).toBe("superseded");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  test("notifications switched off later: kept, retried later without counting an attempt", async () => {
    db.Payment.findOne.mockResolvedValue(order());
    const n = note({ attempts: 1 });
    expect(await notify.deliver(n, { now: NOW, env: {}, fetchImpl: jest.fn() })).toBe("retry");
    expect(n.update).toHaveBeenCalledWith(expect.objectContaining({ next_attempt_at: new Date(NOW + 15 * 60000) }));
    expect(n.attempts).toBe(1);
  });

  test("the schedule adds up to about 28 hours", () => {
    expect(notify.RETRY_MINUTES.reduce((a, b) => a + b, 0) / 60).toBeCloseTo(27.85, 1);
  });
});

describe("run", () => {
  test("queues, then delivers what is due", async () => {
    db.Payment.findOne.mockResolvedValue(order());
    const due = note();
    db.PartnerNotification.findAll.mockResolvedValueOnce([]).mockResolvedValueOnce([due]);
    db.Payment.findAll.mockResolvedValue([order()]);
    const counts = await notify.runOnce({ now: NOW, env: ENV, fetchImpl: jest.fn().mockResolvedValue({ status: 204 }) });
    expect(counts).toMatchObject({ queued: 1, delivered: 1 });
  });
});
