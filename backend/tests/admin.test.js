// Admin panel: sign-in (password + authenticator), sessions, roles, maintenance mode, traffic counts.
// Throwaway partner keys, so the traffic test does not depend on the keys installed on a server.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const KEY_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "admin-keys-"));
process.env.PARTNER_KEYS_DIR = KEY_DIR;
process.env.PARTNER_SPLSUPPLE_RETURN_ORIGIN = "https://exams.jntugv.edu.in";
{
  const { generateKeyPairSync } = require("node:crypto");
  const pem = (key, type) => key.export({ type, format: "pem" });
  const pair = () => generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const write = (dir, files) => { fs.mkdirSync(dir, { recursive: true }); for (const [f, v] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), v); };
  write(path.join(KEY_DIR, "pay"), { "sign.pem": pem(pair().privateKey, "pkcs8"), "enc.pem": pem(pair().privateKey, "pkcs8") });
  write(path.join(KEY_DIR, "partners", "SPLSUPPLE"), { "sign.pub.pem": pem(pair().publicKey, "spki"), "enc.pub.pem": pem(pair().publicKey, "spki") });
}
afterAll(() => fs.rmSync(KEY_DIR, { recursive: true, force: true }));
process.env.RECEIPT_SIGNING_KEY = "unit-test-key-with-at-least-32-bytes";
process.env.PAYMENTS_ENABLED = "true";
process.env.SBI_ENVIRONMENT = "LIVE";

const mockModel = () => ({ findOne: jest.fn(), findAll: jest.fn(), findByPk: jest.fn(), create: jest.fn(), update: jest.fn(), destroy: jest.fn(), count: jest.fn(), upsert: jest.fn(), findAndCountAll: jest.fn() });
jest.mock("../src/models", () => ({
  Payment: mockModel(), AdminUser: mockModel(), AdminSession: mockModel(), AdminAudit: mockModel(), PortalSetting: mockModel(),
  MaintenanceWindow: mockModel(), NotificationContact: mockModel(), MailLog: mockModel(), ApiMetric: mockModel(), CertificateFeeDetail: mockModel(),
  sequelize: { query: jest.fn(), fn: jest.fn(), col: jest.fn(), transaction: jest.fn(), escape: v => `'${String(v).replace(/'/g, "''")}'` }, Sequelize: { Op: require("sequelize").Op },
}));
jest.mock("../src/services/paymentService", () => ({ initiate: jest.fn(), getReceipt: jest.fn(), verifyTransactionWithBank: jest.fn() }));

const express = require("express");
const bodyParser = require("body-parser");
const request = require("supertest");
const db = require("../src/models");
const crypto = require("../src/utils/adminCrypto");
const maintenance = require("../src/services/maintenance");
const apiMetrics = require("../src/services/apiMetrics");

const app = express();
app.use(bodyParser.json());
app.use(apiMetrics.middleware);
app.use("/api/payment", require("../src/routes/payments"));
app.use("/api/system", require("../src/routes/system"));
app.use("/api/admin", require("../src/routes/admin"));
app.use((req, res) => res.status(404).json({ error: "Not found.", code: "NOT_FOUND" }));

const SECRET = crypto.newTotpSecret();
const PASSWORD = "Correct-Horse-42-battery";
let user;
let sessions;

beforeEach(() => {
  jest.clearAllMocks();
  maintenance._setState({ manual: false, window: null, upcoming: [], announcement: null });
  user = { id: 1, username: "registrar", role: "admin", display_name: "R", active: true, failed_attempts: 0, locked_until: null,
    password_hash: crypto.hashPassword(PASSWORD), totp_secret: crypto.sealSecret(SECRET), totp_last_step: 0, setup_required: false };
  user.update = jest.fn(async v => Object.assign(user, v));
  sessions = new Map();
  db.AdminUser.findOne.mockImplementation(async ({ where }) => (where.username === user.username ? user : null));
  db.AdminUser.findByPk.mockImplementation(async () => user);
  db.AdminUser.update.mockImplementation(async (v, { where }) => {
    const ok = (where.totp_last_step ? Object.getOwnPropertySymbols(where.totp_last_step).every(s => user.totp_last_step < where.totp_last_step[s]) : true)
      && (where.setup_required === undefined || user.setup_required === where.setup_required);
    if (ok) Object.assign(user, v);
    return [ok ? 1 : 0];
  });
  db.AdminSession.create.mockImplementation(async s => { sessions.set(s.token_hash, { ...s, destroy: jest.fn(async () => sessions.delete(s.token_hash)), update: jest.fn() }); });
  db.AdminSession.findOne.mockImplementation(async ({ where }) => sessions.get(where.token_hash) || null);
  db.AdminSession.destroy.mockResolvedValue(0);
  db.AdminAudit.create.mockResolvedValue({});
});

const code = (offset = 0) => crypto.totpAt(SECRET, Math.floor(Date.now() / 30000) + offset);
// Each test signs in from its own address, so the 10-per-15-minutes sign-in limit is not shared.
let ip = 0;
beforeEach(() => { ip++; });
async function login(extra = {}) {
  return request(app).post("/api/admin/login").set("X-Real-IP", `10.0.0.${ip}`).send({ username: "registrar", password: PASSWORD, code: code(), ...extra });
}
const cookieOf = res => res.headers["set-cookie"][0].split(";")[0];

describe("admin crypto", () => {
  test("TOTP matches the RFC 6238 test vector", () => {
    const secret = crypto.base32Encode(Buffer.from("12345678901234567890"));
    expect(crypto.totpAt(secret, Math.floor(59 / 30))).toBe("287082");
    expect(crypto.totpAt(secret, Math.floor(1111111109 / 30))).toBe("081804");
  });
  test("a code is accepted once, with one step of drift", () => {
    const now = Date.now(), step = Math.floor(now / 30000);
    expect(crypto.verifyTotp(SECRET, crypto.totpAt(SECRET, step - 1), { now })).toBe(step - 1);
    expect(crypto.verifyTotp(SECRET, crypto.totpAt(SECRET, step), { now, lastStep: step })).toBeNull();
    expect(crypto.verifyTotp(SECRET, crypto.totpAt(SECRET, step - 3), { now })).toBeNull();
  });
  test("passwords and stored secrets", () => {
    const h = crypto.hashPassword("abc");
    expect(crypto.verifyPassword("abc", h)).toBe(true);
    expect(crypto.verifyPassword("abd", h)).toBe(false);
    const sealed = crypto.sealSecret(SECRET);
    expect(sealed).not.toContain(SECRET);
    expect(crypto.openSecret(sealed)).toBe(SECRET);
    expect(() => crypto.openSecret(sealed.slice(0, -2) + "AA")).toThrow();
    expect(crypto.passwordProblem("short1")).toBeTruthy();
    expect(crypto.passwordProblem("long-enough-password-1")).toBeNull();
  });
});

describe("sign-in", () => {
  test("password and current code give a strict, path-limited session cookie", async () => {
    const res = await login();
    expect(res.status).toBe(200);
    expect(res.body.user).toEqual({ id: 1, username: "registrar", role: "admin", display_name: "R", payment_scope: null });
    const c = res.headers["set-cookie"][0];
    expect(c).toMatch(/HttpOnly/); expect(c).toMatch(/Secure/); expect(c).toMatch(/SameSite=Strict/); expect(c).toMatch(/Path=\/api\/admin/);
    expect([...sessions.keys()][0]).not.toBe(cookieOf(res).split("=")[1]); // only a hash is stored
    const me = await request(app).get("/api/admin/me").set("Cookie", cookieOf(res));
    expect(me.body.user.username).toBe("registrar");
  });

  test.each([
    ["wrong password", { password: "nope-nope-nope-1" }],
    ["wrong code", { code: "000000" }],
    ["unknown user", { username: "nobody" }],
  ])("%s gets the same answer", async (_, extra) => {
    const res = await login(extra);
    expect(res.status).toBe(401);
    expect(res.body.error).toBe("Invalid username, password or authenticator code.");
    expect(res.headers["set-cookie"]).toBeUndefined();
  });

  test("the same code cannot be used twice", async () => {
    const c = code();
    expect((await login({ code: c })).status).toBe(200);
    expect((await login({ code: c })).status).toBe(401);
  });

  test("the sign-in rate limit stops guessing from one address", async () => {
    const results = [];
    for (let i = 0; i < 11; i++) results.push((await login({ password: "wrong-password-0" })).status);
    expect(results.slice(0, 10).every(s => s === 401)).toBe(true);
    expect(results[10]).toBe(429);
  });

  test("five failures lock the account for 15 minutes", async () => {
    for (let i = 0; i < 5; i++) await login({ password: "wrong-password-0" });
    expect(new Date(user.locked_until) > new Date()).toBe(true);
    const res = await login();
    expect(res.status).toBe(401);
    expect(res.body.error).toMatch(/15 minutes/);
  });

  test("no session, expired or idle session: sign in again", async () => {
    expect((await request(app).get("/api/admin/overview")).status).toBe(401);
    const res = await login();
    const s = [...sessions.values()][0];
    s.last_seen_at = new Date(Date.now() - 31 * 60000);
    const idle = await request(app).get("/api/admin/me").set("Cookie", cookieOf(res));
    expect(idle.status).toBe(401);
    expect(s.destroy).toHaveBeenCalled();
  });

  test("changes need the X-Admin-Request header and the admin role", async () => {
    const cookie = cookieOf(await login());
    db.PortalSetting.upsert.mockResolvedValue();
    db.PortalSetting.findByPk.mockResolvedValue({ value: JSON.stringify({ on: true, message: "Upgrade", by: "registrar" }) });
    db.MaintenanceWindow.findAll.mockResolvedValue([]);
    const noHeader = await request(app).post("/api/admin/maintenance").set("Cookie", cookie).send({ on: true });
    expect(noHeader.status).toBe(403);
    expect(noHeader.body.code).toBe("ADMIN_CSRF");
    user.role = "viewer";
    const viewer = await request(app).post("/api/admin/maintenance").set("Cookie", cookie).set("X-Admin-Request", "1").send({ on: true });
    expect(viewer.status).toBe(403);
    expect(viewer.body.code).toBe("ADMIN_READ_ONLY");
    user.role = "admin";
    const ok = await request(app).post("/api/admin/maintenance").set("Cookie", cookie).set("X-Admin-Request", "1").send({ on: true, message: "Upgrade" });
    expect(ok.status).toBe(200);
    expect(ok.body.current).toMatchObject({ active: true, source: "manual", message: "Upgrade" });
    expect(db.AdminAudit.create).toHaveBeenCalledWith(expect.objectContaining({ action: "maintenance.on", username: "registrar" }));
  });
});

describe("traffic audit: one bar", () => {
  test("an hour or an IST day; anything else is refused", async () => {
    const cookie = cookieOf(await login());
    db.sequelize.query.mockResolvedValue([]);
    expect((await request(app).get("/api/admin/metrics/bucket?span=hour&at=soon").set("Cookie", cookie)).status).toBe(400);
    expect((await request(app).get("/api/admin/metrics/bucket?span=day&at=29-12-2026").set("Cookie", cookie)).status).toBe(400);
    const hour = await request(app).get("/api/admin/metrics/bucket?span=hour&at=2026-12-29T06:07:00Z").set("Cookie", cookie);
    expect(hour.status).toBe(200);
    expect(hour.body).toMatchObject({ span: "hour", from: "2026-12-29T06:00:00.000Z", to: "2026-12-29T07:00:00.000Z" });
    const day = await request(app).get("/api/admin/metrics/bucket?span=day&at=2026-12-29").set("Cookie", cookie);
    expect(day.body).toMatchObject({ from: "2026-12-28T18:30:00.000Z", to: "2026-12-29T18:30:00.000Z" });
    const sql = db.sequelize.query.mock.calls.map(c => c[0]).join("\n");
    expect(sql).toMatch(/FROM api_misses WHERE hour >= \? AND hour < \?/);
  });
});

describe("team accounts limited to one payment category", () => {
  const SPL = { merchantTxnId: "JNTUGVspl1", payment_category: "SPECIAL_SUPPLEMENTARY", status: "SUCCESS", email: "student@example.org", mobile: "9876543210", gateway_response: JSON.stringify({ statusDescription: "Payment In Clearing" }) };
  const OTHER = { ...SPL, merchantTxnId: "JNTUGVadm1", payment_category: "ADMISSION" };
  async function teamSession() {
    Object.assign(user, { role: "viewer", payment_scope: "SPECIAL_SUPPLEMENTARY" });
    return cookieOf(await login());
  }

  test("sign-in tells the panel the account's scope", async () => {
    Object.assign(user, { role: "viewer", payment_scope: "SPECIAL_SUPPLEMENTARY" });
    const res = await login();
    expect(res.body.user).toMatchObject({ role: "viewer", payment_scope: "SPECIAL_SUPPLEMENTARY" });
    const me = await request(app).get("/api/admin/me").set("Cookie", cookieOf(res));
    expect(me.body.user.payment_scope).toBe("SPECIAL_SUPPLEMENTARY");
  });

  test("the list only ever shows its own category, whatever filter is asked for", async () => {
    const cookie = await teamSession();
    db.Payment.findAndCountAll.mockResolvedValue({ rows: [SPL], count: 1 });
    const res = await request(app).get("/api/admin/payments?category=ADMISSION&partner=NONE").set("Cookie", cookie);
    expect(res.status).toBe(200);
    expect(db.Payment.findAndCountAll.mock.calls[0][0].where.payment_category).toBe("SPECIAL_SUPPLEMENTARY");
    expect(res.body.rows[0].mobile).toBe("••••••3210");
    expect(res.body.rows[0].bank_stage).toBe("Payment In Clearing");
    expect(res.body.rows[0].clearance).toMatchObject({ key: "CLEARING", label: "In clearing", done: false });
    expect(res.body.rows[0].gateway_response).toBeUndefined();
  });

  test("a payment of another category is not found; its own is shown masked", async () => {
    const cookie = await teamSession();
    db.Payment.findOne.mockResolvedValueOnce(OTHER);
    expect((await request(app).get("/api/admin/payments/JNTUGVadm1").set("Cookie", cookie)).status).toBe(404);
    db.Payment.findOne.mockResolvedValueOnce(SPL);
    const own = await request(app).get("/api/admin/payments/JNTUGVspl1").set("Cookie", cookie);
    expect(own.status).toBe(200);
    expect(own.body.order.email).not.toBe(SPL.email);
  });

  test("payments can be filtered by clearance stage; only paid orders have one", async () => {
    const cookie = await teamSession();
    db.Payment.findAndCountAll.mockResolvedValue({ rows: [], count: 0 });
    expect((await request(app).get("/api/admin/payments?stage=UNSETTLED&status=PENDING").set("Cookie", cookie)).status).toBe(200);
    const where = db.Payment.findAndCountAll.mock.calls[0][0].where;
    expect(where.status).toBe("SUCCESS");
    const sql = Object.getOwnPropertySymbols(where).map(s => where[s])[0][0].val;
    expect(sql).toMatch(/NOT IN \('Transaction Settled', 'Transaction Paid Out'\)/);
    expect((await request(app).get("/api/admin/payments?stage=HOLD").set("Cookie", cookie)).status).toBe(200);
    const hold = db.Payment.findAndCountAll.mock.calls[1][0].where;
    expect(Object.getOwnPropertySymbols(hold).map(s => hold[s])[0][0].val).toMatch(/= 'Transaction Hold'$/);
    expect((await request(app).get("/api/admin/payments?stage=DROP%20TABLE").set("Cookie", cookie)).status).toBe(400);
  });

  test("the CSV is limited to its own category", async () => {
    const cookie = await teamSession();
    db.Payment.findAll.mockResolvedValue([{ createdAt: new Date("2026-12-16T05:00:00Z"), merchantTxnId: "JNTUGVspl1", bankTxnId: "A1", status: "SUCCESS", amount: "100.00",
      payment_mode: "UPI", payment_category: "SPECIAL_SUPPLEMENTARY", payment_type: "x", course: null, partner_id: "SPLSUPPLE", partner_ref: "R1",
      student_roll: "21X", student_name: "N", remarks: null, gateway_response: JSON.stringify({ statusDescription: "Transaction Settled" }) }]);
    const res = await request(app).get("/api/admin/payments.csv?status=SUCCESS").set("Cookie", cookie);
    expect(res.status).toBe(200);
    const [head, row] = res.text.replace(/^\uFEFF/, "").split("\r\n");
    expect(head.split(",").slice(3, 6)).toEqual(["Status", "SBI stage", "Amount"]);
    expect(row.split(",").slice(3, 6)).toEqual(["SUCCESS", "Transaction Settled", "100.00"]);
    expect(db.Payment.findAll.mock.calls[0][0].where).toMatchObject({ payment_category: "SPECIAL_SUPPLEMENTARY", status: "SUCCESS" });
    expect(res.headers["content-disposition"]).toMatch(/jntugv-special-supplementary-payments-/);
  });

  test.each([
    ["get", "/api/admin/overview"], ["get", "/api/admin/reports"], ["get", "/api/admin/reports.csv"], ["get", "/api/admin/metrics"], ["get", "/api/admin/metrics/bucket?span=hour&at=2026-12-29T06:00:00Z"],
    ["get", "/api/admin/partners"], ["get", "/api/admin/maintenance"], ["get", "/api/admin/contacts"], ["get", "/api/admin/audit"],
    ["post", "/api/admin/payments/JNTUGVspl1/verify"], ["post", "/api/admin/maintenance"],
    ["get", "/api/admin/logs"], ["get", "/api/admin/mail/log"], ["post", "/api/admin/maintenance/announcement"], ["put", "/api/admin/maintenance/windows/1"],
  ])("everything else is refused: %s %s", async (method, url) => {
    const cookie = await teamSession();
    const res = await request(app)[method](url).set("Cookie", cookie).set("X-Admin-Request", "1").send({});
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("ADMIN_SCOPE");
  });

  test("a plain viewer still cannot download the payments CSV", async () => {
    user.role = "viewer";
    const cookie = cookieOf(await login());
    expect((await request(app).get("/api/admin/payments.csv").set("Cookie", cookie)).status).toBe(403);
  });
});

describe("first sign-in: one-time password, QR code, own password", () => {
  const ONE_TIME = "Abcd-Efgh-Jkmn-Pqrs-7";
  beforeEach(() => {
    Object.assign(user, { setup_required: true, password_hash: crypto.hashPassword(ONE_TIME), totp_secret: null, totp_pending: null,
      password_expires_at: new Date(Date.now() + 3600000) });
  });
  const firstLogin = () => request(app).post("/api/admin/login").set("X-Real-IP", `10.1.0.${ip}`).send({ username: "registrar", password: ONE_TIME });

  test("one-time passwords are accepted in lower case; personal passwords are exact", async () => {
    Object.assign(user, { password_hash: crypto.hashPassword("ACDE-FGHJ-KMNP-QRTU") });
    const res = await request(app).post("/api/admin/login").set("X-Real-IP", `10.1.0.${ip}`).send({ username: "registrar", password: "acde-fghj-kmnp-qrtu" });
    expect(res.status).toBe(200);
    expect(res.body.setup).toBe(true);
    Object.assign(user, { setup_required: false, totp_secret: crypto.sealSecret(crypto.newTotpSecret()) });
    const own = await request(app).post("/api/admin/login").set("X-Real-IP", `10.1.1.${ip}`).send({ username: "registrar", password: "acde-fghj-kmnp-qrtu", code: "123456" });
    expect(own.status).toBe(401);
  });

  test("spaces copied around the one-time password are ignored", async () => {
    const res = await request(app).post("/api/admin/login").set("X-Real-IP", `10.1.0.${ip}`).send({ username: " Registrar ", password: ` ${ONE_TIME}\n` });
    expect(res.status).toBe(200);
    expect(res.body.setup).toBe(true);
  });

  test("the one-time password opens only a short setup session with the QR code", async () => {
    const res = await firstLogin();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ setup: true, user: { username: "registrar", display_name: "R" } });
    expect(res.headers["set-cookie"][0]).toMatch(/Max-Age=900/);
    const cookie = cookieOf(res);
    const panel = await request(app).get("/api/admin/overview").set("Cookie", cookie);
    expect(panel.status).toBe(401);
    expect(panel.body.code).toBe("ADMIN_SETUP");
    const qr = await request(app).get("/api/admin/setup").set("Cookie", cookie);
    expect(qr.status).toBe(200);
    expect(qr.body.qr).toMatch(/^<svg/);
    expect(qr.body.otpauth).toMatch(/^otpauth:\/\/totp\/JntugvEpay%20Admin:registrar\?secret=[A-Z2-7]+/);
    const again = await request(app).get("/api/admin/setup").set("Cookie", cookie);
    expect(again.body.key).toBe(qr.body.key); // same key until setup is finished
    expect(user.totp_pending).not.toContain(qr.body.key.replace(/ /g, "")); // stored encrypted
  });

  test("finishing setup needs a new strong password and a code from the scanned key; then normal sign-in", async () => {
    const cookie = cookieOf(await firstLogin());
    const { body } = await request(app).get("/api/admin/setup").set("Cookie", cookie);
    const secret = body.key.replace(/ /g, "");
    const finish = data => request(app).post("/api/admin/setup").set("Cookie", cookie).set("X-Admin-Request", "1").send(data);
    expect((await finish({ password: "short1", code: crypto.totpAt(secret, Math.floor(Date.now() / 30000)) })).status).toBe(400);
    expect((await finish({ password: ONE_TIME, code: crypto.totpAt(secret, Math.floor(Date.now() / 30000)) })).body.error).toMatch(/new password/);
    expect((await finish({ password: "My-own-password-2026", code: "123456" === crypto.totpAt(secret, Math.floor(Date.now() / 30000)) ? "654321" : "123456" })).body.error).toMatch(/does not match/);
    const done = await finish({ password: "My-own-password-2026", code: crypto.totpAt(secret, Math.floor(Date.now() / 30000)) });
    expect(done.status).toBe(200);
    expect(done.body.user).toMatchObject({ username: "registrar", role: "admin" });
    expect(user).toMatchObject({ setup_required: false, totp_pending: null, password_expires_at: null });
    expect(crypto.openSecret(user.totp_secret)).toBe(secret);
    const me = await request(app).get("/api/admin/me").set("Cookie", cookieOf(done));
    expect(me.status).toBe(200);
    // The one-time password no longer works; the new password + next code does.
    expect((await firstLogin()).status).toBe(401);
    const next = await request(app).post("/api/admin/login").set("X-Real-IP", `10.2.0.${ip}`)
      .send({ username: "registrar", password: "My-own-password-2026", code: crypto.totpAt(secret, Math.floor(Date.now() / 30000) + 1) });
    expect(next.status).toBe(200);
    expect(next.body.setup).toBeUndefined();
  });

  test("an expired one-time password is refused; setup pages need a setup session", async () => {
    user.password_expires_at = new Date(Date.now() - 1000);
    const res = await firstLogin();
    expect(res.status).toBe(401);
    expect(res.body.error).toMatch(/expired/);
    expect((await request(app).get("/api/admin/setup")).status).toBe(401);
    user.password_expires_at = new Date(Date.now() + 3600000);
    user.setup_required = false; user.password_hash = crypto.hashPassword(PASSWORD); user.totp_secret = crypto.sealSecret(SECRET);
    const full = await login();
    expect((await request(app).get("/api/admin/setup").set("Cookie", cookieOf(full))).body.code).toBe("ADMIN_SIGNIN");
  });
});

describe("maintenance mode", () => {
  test("new payments and the payment page are closed; status and returns stay open", async () => {
    maintenance._setState({ manual: true, manualMessage: "Server upgrade until 6 pm." });
    const initiate = await request(app).post("/api/payment/initiate").send({});
    expect(initiate.status).toBe(503);
    expect(initiate.body).toMatchObject({ code: "MAINTENANCE", error: "Server upgrade until 6 pm." });
    const checkout = await request(app).get("/api/payment/checkout/anything");
    expect(checkout.body.code).toBe("MAINTENANCE");
    const status = await request(app).get("/api/payment/status/JNTUGV0123");
    expect(status.body.code).not.toBe("MAINTENANCE");
    const notice = await request(app).get("/api/system/maintenance");
    expect(notice.body).toMatchObject({ active: true, message: "Server upgrade until 6 pm." });
  });

  test("a scheduled window closes payments only while it runs, and is announced a week ahead", async () => {
    const hour = 3600000, now = Date.now();
    const win = { id: 3, title: "Database upgrade", message: "Payments paused.", starts_at: new Date(now + 2 * 86400000), ends_at: new Date(now + 2 * 86400000 + hour) };
    maintenance._setState({ upcoming: [win] });
    expect((await request(app).get("/api/system/maintenance")).body).toMatchObject({ active: false, upcoming: [{ id: 3, title: "Database upgrade" }] });
    expect(maintenance.current().active).toBe(false);
    const running = { ...win, starts_at: new Date(now - hour), ends_at: new Date(now + hour) };
    maintenance._setState({ window: running, upcoming: [] });
    expect(maintenance.current()).toMatchObject({ active: true, source: "scheduled", title: "Database upgrade" });
    expect((await request(app).post("/api/payment/initiate").send({})).status).toBe(503);
  });
});

describe("maintenance notices", () => {
  test("announcement, then only the nearest due reminder, start and end; each person once", async () => {
    const now = new Date("2026-12-20T10:00:00Z");
    const win = { id: 9, title: "Upgrade", message: "Payments paused for an upgrade.", audiences: "PARTNER,STAFF", reminders: "1440,60",
      status: "SCHEDULED", notices_sent: "[]", starts_at: new Date(now.getTime() + 30 * 60000), ends_at: new Date(now.getTime() + 90 * 60000) };
    db.MaintenanceWindow.findAll.mockResolvedValue([win]);
    db.MaintenanceWindow.update.mockImplementation(async v => Object.assign(win, v));
    db.NotificationContact.findAll.mockResolvedValue([{ group_name: "PARTNER", email: "dev@exams.example.org" }, { group_name: "STAFF", email: "DEV@exams.example.org" }]);
    db.MailLog.findAll.mockResolvedValue([]);
    db.MailLog.create.mockResolvedValue({});
    db.PortalSetting.findByPk.mockResolvedValue(null);
    await maintenance.tick(now);
    expect(db.MailLog.create).toHaveBeenCalledTimes(1); // one address, once (duplicates removed)
    expect(db.MailLog.create.mock.calls[0][0]).toMatchObject({ notice: "announce", status: "SKIPPED" }); // no SMTP in tests
    expect(JSON.parse(win.notices_sent)).toEqual(expect.arrayContaining(["announce", "remind-60", "remind-1440"]));
    db.MailLog.create.mockClear();
    await maintenance.tick(new Date(now.getTime() + 31 * 60000));
    expect(win.status).toBe("ACTIVE");
    expect(db.MailLog.create.mock.calls.map(c => c[0].notice)).toEqual(["start"]);
    db.MailLog.create.mockClear();
    await maintenance.tick(new Date(now.getTime() + 91 * 60000));
    expect(win.status).toBe("COMPLETED");
    expect(db.MailLog.create.mock.calls.map(c => c[0].notice)).toEqual(["end"]);
  });

  test("mail text names the window in India time and never contains HTML from the message", () => {
    const m = maintenance.compose({ title: "Upgrade", message: "<b>x</b>", starts_at: new Date("2026-12-20T12:30:00Z"), ends_at: new Date("2026-12-20T13:30:00Z") }, "announce");
    expect(m.text).toMatch(/20 Dec 2026, 6:00 pm IST/i);
    expect(m.html).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(m.subject).toBe("[JntugvEpay] Scheduled maintenance: Upgrade");
    expect(m.text).toContain("Support: support.epay@jntugv.edu.in");
    expect(m.html).toContain('href="mailto:support.epay@jntugv.edu.in"');
    expect(m.text).not.toMatch(/do not reply/i);
  });

  test("portal mail is sent as JntugvEpay and replies go to the support mailbox", () => {
    const mailer = require("../src/services/mailer");
    const cfg = mailer.config({ SMTP_HOST: "smtp.gmail.com", SMTP_USER: "support.epay@jntugv.edu.in", SMTP_PASS: "x" });
    expect(cfg.from).toBe("JntugvEpay <support.epay@jntugv.edu.in>");
    expect(cfg.replyTo).toBe("support.epay@jntugv.edu.in");
    expect(mailer.config({})).toBeNull();
  });
});

describe("payment filters", () => {
  const ROW = { merchantTxnId: "JNTUGVa1", payment_category: "ADMISSION", status: "SUCCESS", amount: "1000.00", payment_mode: "UPI", email: "student@example.org", mobile: "9876543210",
    gateway_response: JSON.stringify({ statusDescription: "Transaction Settled", serviceCharge: "0.00", gst: "0.00", verifiedAt: "2026-12-17T00:00:00Z" }) };

  test("pay mode, amount range, sort and page size; totals cover every page; choices come from the data", async () => {
    user.role = "viewer";
    const cookie = cookieOf(await login());
    db.Payment.findAndCountAll.mockResolvedValue({ rows: [ROW], count: 41 });
    db.Payment.findAll
      .mockResolvedValueOnce([{ status: "SUCCESS", n: "40", amount: "40000.00" }, { status: "FAILED", n: "1", amount: "500.00" }])
      .mockResolvedValueOnce([{ c: "EXAMINATION" }, { c: "ADMISSION" }])
      .mockResolvedValueOnce([{ m: "UPI" }, { m: "NB" }]);
    const res = await request(app).get("/api/admin/payments?mode=UPI&min=500&max=5000&sort=amount_desc&size=50&q=21X").set("Cookie", cookie);
    expect(res.status).toBe(200);
    const call = db.Payment.findAndCountAll.mock.calls[0][0];
    expect(call.where).toMatchObject({ payment_mode: "UPI" });
    const { Op } = require("sequelize");
    expect(call.where.amount).toEqual({ [Op.gte]: 500, [Op.lte]: 5000 });
    expect(call.order).toEqual([["amount", "DESC"], ["createdAt", "DESC"]]);
    expect(call.limit).toBe(50);
    expect(res.body.summary).toEqual({ SUCCESS: { count: 40, amount: 40000 }, FAILED: { count: 1, amount: 500 } });
    expect(res.body.choices).toEqual({ categories: ["ADMISSION", "EXAMINATION"], modes: ["NB", "UPI"] });
    expect(res.body.rows[0].email).not.toBe(ROW.email);
  });

  test("live payments by default; test payments on their own or with everything, and the list says how many are hidden", async () => {
    const cookie = cookieOf(await login());
    db.Payment.findAndCountAll.mockResolvedValue({ rows: [{ ...ROW, is_test: 1 }], count: 1 });
    db.Payment.findAll.mockResolvedValue([]);
    db.Payment.count.mockResolvedValue(3);
    let res = await request(app).get("/api/admin/payments").set("Cookie", cookie);
    expect(db.Payment.findAndCountAll.mock.calls[0][0].where.is_test).toBe(false);
    expect(db.Payment.count.mock.calls[0][0].where.is_test).toBe(true);
    expect(res.body).toMatchObject({ test: "live", hidden: 3 });
    expect(res.body.rows[0].is_test).toBe(true);
    res = await request(app).get("/api/admin/payments?test=test").set("Cookie", cookie);
    expect(db.Payment.findAndCountAll.mock.calls[1][0].where.is_test).toBe(true);
    expect(db.Payment.count.mock.calls[1][0].where.is_test).toBe(false);
    res = await request(app).get("/api/admin/payments?test=all").set("Cookie", cookie);
    expect(db.Payment.findAndCountAll.mock.calls[2][0].where).not.toHaveProperty("is_test");
    expect(res.body.hidden).toBe(0);
    expect((await request(app).get("/api/admin/payments?test=maybe").set("Cookie", cookie)).status).toBe(400);
  });

  test("bad filters are refused", async () => {
    const cookie = cookieOf(await login());
    for (const q of ["min=5000&max=10", "sort=random", "mode=up%20i", "size=1000"]) {
      expect((await request(app).get(`/api/admin/payments?${q}`).set("Cookie", cookie)).status).toBe(400);
    }
  });

  test("the CSV follows the filters and adds charges and settlement", async () => {
    const cookie = cookieOf(await login());
    db.Payment.findAll.mockResolvedValue([{ createdAt: new Date("2026-12-16T05:00:00Z"), merchantTxnId: "JNTUGVa1", bankTxnId: "A1", status: "SUCCESS", amount: "1.00",
      payment_mode: "UPI", payment_category: "ADMISSION", payment_type: "x", course: null, partner_id: null, partner_ref: null, student_roll: "21X", student_name: "N", remarks: null,
      is_test: 1, gateway_response: JSON.stringify({ statusDescription: "Payment In Clearing", serviceCharge: "0.01", gst: "0.00" }) }]);
    const res = await request(app).get("/api/admin/payments.csv?mode=UPI&min=1&test=all").set("Cookie", cookie);
    expect(res.status).toBe(200);
    expect(db.Payment.findAll.mock.calls[0][0].where).toMatchObject({ payment_mode: "UPI" });
    expect(res.headers["content-disposition"]).toMatch(/-with-tests-/);
    const [head, row] = res.text.replace(/^\uFEFF/, "").split("\r\n");
    expect(head.split(",").slice(-7)).toEqual(["Test payment", "Transaction charge", "GST on charge", "Charges paid by", "Total paid", "Settled", "Payout"]);
    expect(row.split(",").slice(-7)).toEqual(["Yes", "0.01", "0.00", "STUDENT", "1.01", "No", "In process"]);
    expect(db.AdminAudit.create).toHaveBeenCalledWith(expect.objectContaining({ action: "report.export", detail: expect.stringMatching(/test=all mode=UPI min=1$/) }));
  });

  test("payment detail shows charges, settlement and, to admins, who looked at or re-checked it", async () => {
    const cookie = cookieOf(await login());
    db.Payment.findOne.mockResolvedValue(ROW);
    db.AdminAudit.findAll.mockResolvedValue([{ createdAt: new Date(), username: "registrar", action: "payment.verify", detail: "JNTUGVa1 SUCCESS -> SUCCESS" }]);
    let res = await request(app).get("/api/admin/payments/JNTUGVa1").set("Cookie", cookie);
    expect(res.body).toMatchObject({ charges: { total_paid: "1000.00" }, settlement: { settled: true, stage: "SETTLED" }, history: [{ action: "payment.verify" }] });
    user.role = "viewer";
    res = await request(app).get("/api/admin/payments/JNTUGVa1").set("Cookie", cookie);
    expect(res.body.history).toBeUndefined();
  });
});

describe("maintenance messages", () => {
  const H = { "X-Admin-Request": "1" };
  beforeEach(() => {
    db.PortalSetting.upsert.mockResolvedValue();
    db.MaintenanceWindow.findAll.mockResolvedValue([]);
  });

  test("the message can be changed while maintenance is on, keeping when and by whom it was switched on", async () => {
    const cookie = cookieOf(await login());
    maintenance._setState({ manual: true, manualMessage: "Old", manualSince: "2026-12-17T01:00:00.000Z", manualBy: "dmc" });
    let stored;
    db.PortalSetting.upsert.mockImplementation(async v => { stored = v; });
    db.PortalSetting.findByPk.mockImplementation(async key => (key === "maintenance" && stored ? stored : null));
    const res = await request(app).post("/api/admin/maintenance").set("Cookie", cookie).set(H).send({ on: true, message: "Back at 6 pm" });
    expect(res.status).toBe(200);
    expect(JSON.parse(stored.value)).toMatchObject({ on: true, message: "Back at 6 pm", since: "2026-12-17T01:00:00.000Z", by: "dmc", editedBy: "registrar" });
    expect(db.AdminAudit.create).toHaveBeenCalledWith(expect.objectContaining({ action: "maintenance.message" }));
  });

  test("a portal announcement shows on the public site without closing payments", async () => {
    const cookie = cookieOf(await login());
    let stored = null;
    db.PortalSetting.upsert.mockImplementation(async v => { stored = v; });
    db.PortalSetting.findByPk.mockImplementation(async key => (key === "announcement" && stored ? stored : null));
    expect((await request(app).post("/api/admin/maintenance/announcement").set("Cookie", cookie).set(H).send({ on: true, message: "short" })).status).toBe(400);
    expect((await request(app).post("/api/admin/maintenance/announcement").set("Cookie", cookie).set(H)
      .send({ on: true, message: "Fee payment closes on 31 December.", until: "2020-01-01T00:00:00Z" })).status).toBe(400);
    const res = await request(app).post("/api/admin/maintenance/announcement").set("Cookie", cookie).set(H)
      .send({ on: true, title: "Last date", message: "Fee payment closes on 31 December.", tone: "warning" });
    expect(res.status).toBe(200);
    const notice = (await request(app).get("/api/system/maintenance")).body;
    expect(notice).toMatchObject({ active: false, announcement: { title: "Last date", message: "Fee payment closes on 31 December.", tone: "warning" } });
    expect((await request(app).post("/api/payment/initiate").send({})).body.code).not.toBe("MAINTENANCE");
    await request(app).post("/api/admin/maintenance/announcement").set("Cookie", cookie).set(H).send({ on: false });
    expect((await request(app).get("/api/system/maintenance")).body.announcement).toBeNull();
    expect(db.AdminAudit.create).toHaveBeenCalledWith(expect.objectContaining({ action: "announcement.off" }));
  });

  test("a scheduled window can be changed; a new start recomputes reminders; an update can be mailed", async () => {
    const cookie = cookieOf(await login());
    const day = 86400000, now = Date.now();
    const win = { id: 4, title: "Upgrade", message: "Payments paused for an upgrade.", audiences: "STAFF", reminders: "1440,60", status: "SCHEDULED",
      notices_sent: JSON.stringify(["announce", "remind-1440"]), starts_at: new Date(now + 2 * day), ends_at: new Date(now + 2 * day + 3600000) };
    db.MaintenanceWindow.findByPk.mockImplementation(async () => ({ ...win }));
    db.MaintenanceWindow.count.mockResolvedValue(0);
    db.MaintenanceWindow.update.mockImplementation(async v => Object.assign(win, v));
    db.NotificationContact.findAll.mockResolvedValue([{ group_name: "STAFF", email: "staff@jntugv.edu.in" }]);
    db.MailLog.findAll.mockResolvedValue([]);
    db.MailLog.create.mockResolvedValue({});
    const starts = new Date(now + 3 * day), ends = new Date(now + 3 * day + 7200000);
    const res = await request(app).put("/api/admin/maintenance/windows/4").set("Cookie", cookie).set(H)
      .send({ message: "Payments paused for a database upgrade.", starts_at: starts, ends_at: ends, notify: true });
    expect(res.status).toBe(200);
    expect(win.message).toBe("Payments paused for a database upgrade.");
    expect(JSON.parse(win.notices_sent)).toEqual(["announce", "update-1"]); // reminders worked out again from the new start
    expect(db.MailLog.create).toHaveBeenCalledWith(expect.objectContaining({ notice: "update-1", recipient: "staff@jntugv.edu.in" }));
    const mail = maintenance.compose(win, "update-1");
    expect(mail.subject).toBe("[JntugvEpay] Maintenance updated: Upgrade");
    expect(mail.text).toMatch(/will now be paused from/);
    expect(db.AdminAudit.create).toHaveBeenCalledWith(expect.objectContaining({ action: "maintenance.window.update" }));
  });

  test("a running window keeps its start; the end can move; overlaps and past ends are refused", async () => {
    const cookie = cookieOf(await login());
    const now = Date.now();
    const win = { id: 5, title: "Upgrade", message: "Payments paused for an upgrade.", audiences: "STAFF", reminders: "60", status: "ACTIVE",
      notices_sent: JSON.stringify(["announce", "start"]), starts_at: new Date(now - 3600000), ends_at: new Date(now + 3600000) };
    db.MaintenanceWindow.findByPk.mockImplementation(async () => ({ ...win }));
    db.MaintenanceWindow.update.mockImplementation(async v => Object.assign(win, v));
    db.MaintenanceWindow.count.mockResolvedValue(0);
    const put = body => request(app).put("/api/admin/maintenance/windows/5").set("Cookie", cookie).set(H).send(body);
    expect((await put({ starts_at: new Date(now + 3600000) })).status).toBe(400);
    expect((await put({ ends_at: new Date(now - 60000) })).status).toBe(400);
    db.MaintenanceWindow.count.mockResolvedValueOnce(1);
    expect((await put({ ends_at: new Date(now + 7200000) })).body.error).toMatch(/overlaps/);
    const ok = await put({ ends_at: new Date(now + 7200000) });
    expect(ok.status).toBe(200);
    expect(new Date(win.ends_at).getTime()).toBe(now + 7200000);
    expect(db.MailLog.create).not.toHaveBeenCalled();
    db.MaintenanceWindow.findByPk.mockResolvedValueOnce({ ...win, status: "COMPLETED" });
    expect((await put({ title: "Late" })).status).toBe(404);
  });
});

describe("logs", () => {
  test("audit log: filters, paging and CSV; admins only", async () => {
    const cookie = cookieOf(await login());
    db.AdminAudit.findAndCountAll.mockResolvedValue({ rows: [{ id: 1, createdAt: new Date(), username: "registrar", action: "maintenance.on", detail: "=cmd", ip: "10.0.0.1" }], count: 1 });
    db.AdminAudit.findAll.mockResolvedValueOnce([{ u: "registrar" }]).mockResolvedValueOnce([{ action: "maintenance.on", n: "3" }]);
    const res = await request(app).get("/api/admin/audit?user=registrar&action=maintenance.&from=2026-12-01&to=2026-12-17&page=2&size=20").set("Cookie", cookie);
    expect(res.status).toBe(200);
    const call = db.AdminAudit.findAndCountAll.mock.calls[0][0];
    expect(call.where.username).toBe("registrar");
    expect(call.offset).toBe(20);
    expect(res.body).toMatchObject({ total: 1, users: ["registrar"], actions: [{ action: "maintenance.on", count: 3 }] });
    db.AdminAudit.findAll.mockResolvedValueOnce([{ createdAt: new Date("2026-12-17T00:00:00Z"), username: "registrar", action: "x", detail: "=cmd", ip: "10.0.0.1" }]);
    const csv = await request(app).get("/api/admin/audit?format=csv").set("Cookie", cookie);
    expect(csv.text.split("\r\n")[1]).toBe("2026-12-17 05:30:00,registrar,x,'=cmd,10.0.0.1");
    user.role = "viewer";
    expect((await request(app).get("/api/admin/audit").set("Cookie", cookie)).status).toBe(403);
  });

  test("mail log: filters and masked student addresses", async () => {
    const cookie = cookieOf(await login());
    db.MailLog.findAndCountAll.mockResolvedValue({ rows: [{ id: 1, notice: "announce", audience: "STUDENT", recipient: "student@example.org", status: "FAILED" }], count: 1 });
    db.MailLog.findAll.mockResolvedValue([{ status: "FAILED", n: "1" }]);
    const res = await request(app).get("/api/admin/mail/log?status=FAILED&audience=STUDENT&notice=remind-").set("Cookie", cookie);
    expect(res.status).toBe(200);
    expect(db.MailLog.findAndCountAll.mock.calls[0][0].where).toMatchObject({ status: "FAILED", audience: "STUDENT" });
    expect(res.body.log[0].recipient).not.toBe("student@example.org");
    expect(res.body.totals).toEqual({ FAILED: 1 });
  });

  test("system log: recent events with personal fields hidden; admins only", async () => {
    const logger = require("../src/utils/logger");
    logger.warn("test.event_for_admin_log", { errorName: "Boom", email: "someone@example.org", student_name: "Name", status: "PENDING" });
    const cookie = cookieOf(await login());
    const res = await request(app).get("/api/admin/logs?level=warn&event=test.").set("Cookie", cookie);
    expect(res.status).toBe(200);
    expect(res.body.events[0]).toMatchObject({ level: "warn", event: "test.event_for_admin_log",
      meta: { errorName: "Boom", email: "[hidden]", student_name: "[hidden]", status: "PENDING" } });
    expect(res.body.summary.counts.warn).toBeGreaterThan(0);
    user.role = "viewer";
    expect((await request(app).get("/api/admin/logs").set("Cookie", cookie)).status).toBe(403);
  });
});

describe("API traffic", () => {
  test("requests are counted per route, partner and error code, without personal data", async () => {
    apiMetrics._pending.clear();
    await request(app).get("/api/system/health");
    await request(app).get("/api/nothing-here");
    await request(app).post("/api/payment/initiate").set("X-Partner-Id", "SPLSUPPLE").set("Content-Type", "application/jose").send("x");
    await request(app).post("/api/payment/initiate").set("X-Partner-Id", "WHOEVER").set("Content-Type", "application/jose").send("x");
    const keys = [...apiMetrics._pending.keys()].map(k => k.split("|").slice(1).join("|"));
    expect(keys).toEqual(expect.arrayContaining([
      "system.health||200|", "unmatched||404|NOT_FOUND",
      "partner.initiate|SPLSUPPLE|400|PARTNER_DECRYPT", "partner.initiate|UNKNOWN|401|PARTNER_UNKNOWN",
    ]));
  });
});

describe("certificate type in the panel (29 Dec 2026)", () => {
  // Partners send payment_type "CERTIFICATE"; the real type (PC, MOI, ...) is in certificate_fee_details.
  const CERT = { transaction_id: 7, merchantTxnId: "JNTUGVcert1", payment_category: "CERTIFICATE", payment_type: "CERTIFICATE", partner_id: "EXAMS", status: "SUCCESS",
    amount: "650.00", payment_mode: "UPI", email: "s@example.org", mobile: "9876543210", gateway_response: JSON.stringify({ statusDescription: "Transaction Settled" }) };

  test("the payments list shows each certificate order's type and name, and no internal id", async () => {
    user.role = "viewer";
    const cookie = cookieOf(await login());
    db.Payment.findAndCountAll.mockResolvedValue({ rows: [CERT, { ...CERT, transaction_id: 8, merchantTxnId: "JNTUGVadm9", payment_category: "ADMISSION", payment_type: "ADMISSION" }], count: 2 });
    db.Payment.findAll.mockResolvedValue([]);
    db.CertificateFeeDetail.findAll.mockResolvedValue([{ paymentId: 7, certificate_type: "MOI" }]);
    const res = await request(app).get("/api/admin/payments").set("Cookie", cookie);
    expect(res.status).toBe(200);
    expect(db.CertificateFeeDetail.findAll.mock.calls[0][0].where).toEqual({ paymentId: [7] });
    expect(res.body.rows[0]).toMatchObject({ certificate_type: "MOI", certificate_name: "Medium of Instruction Certificate" });
    expect(res.body.rows[1]).not.toHaveProperty("certificate_type");
    expect(res.body.rows[0]).not.toHaveProperty("transaction_id");
  });

  test("the payment page shows the certificate type", async () => {
    const cookie = cookieOf(await login());
    db.Payment.findOne.mockResolvedValue(CERT);
    db.CertificateFeeDetail.findAll.mockResolvedValue([{ paymentId: 7, certificate_type: "PC" }]);
    const res = await request(app).get("/api/admin/payments/JNTUGVcert1").set("Cookie", cookie);
    expect(res.status).toBe(200);
    expect(res.body.order).toMatchObject({ certificate_type: "PC", certificate_name: "Provisional Certificate" });
    expect(res.body.order).not.toHaveProperty("transaction_id");
  });

  test("the CSV Type column names the certificate, with its code", async () => {
    const cookie = cookieOf(await login());
    db.Payment.findAll.mockResolvedValue([{ createdAt: new Date("2026-12-29T05:00:00Z"), merchantTxnId: "JNTUGVcert1", bankTxnId: "A1", status: "SUCCESS", amount: "650.00",
      payment_mode: "UPI", payment_category: "CERTIFICATE", payment_type: "CERTIFICATE", course: "BTECH", partner_id: "EXAMS", partner_ref: "R1",
      student_roll: "21X", student_name: "N", remarks: null, is_test: 0, gateway_response: JSON.stringify({ statusDescription: "Transaction Settled" }), transaction_id: 7 }]);
    db.CertificateFeeDetail.findAll.mockResolvedValue([{ paymentId: 7, certificate_type: "DUPLICATE_MARKS_MEMO" }]);
    const res = await request(app).get("/api/admin/payments.csv").set("Cookie", cookie);
    expect(res.status).toBe(200);
    const [head, row] = res.text.replace(/^\uFEFF/, "").split("\r\n");
    const t = head.split(",").indexOf("Type");
    expect(row.split(",")[t]).toBe("Duplicate Marks Memo (DUPLICATE_MARKS_MEMO)");
    expect(row.split(",")).not.toContain("7");
  });
});

describe("search by roll or name, and the certificate type filter (2 Jan 2027)", () => {
  const { Op } = require("sequelize");
  const listed = async (qs) => {
    user.role = "viewer";
    const cookie = cookieOf(await login());
    db.Payment.findAndCountAll.mockResolvedValue({ rows: [], count: 0 });
    db.Payment.findAll.mockResolvedValue([]);
    const res = await request(app).get(`/api/admin/payments?${qs}`).set("Cookie", cookie);
    return { res, where: db.Payment.findAndCountAll.mock.calls.at(-1)?.[0].where };
  };

  test("search by roll looks only at the roll / application no.", async () => {
    const { res, where } = await listed("q=22VV5A&by=roll");
    expect(res.status).toBe(200);
    expect(where[Op.and]).toEqual([{ student_roll: { [Op.like]: "%22VV5A%" } }]);
  });

  test("search by name looks only at the name, with wildcards escaped", async () => {
    const { where } = await listed("q=R%25AO_&by=name");
    expect(where[Op.and]).toEqual([{ student_name: { [Op.like]: "%R\\%AO\\_%" } }]);
  });

  test("search by anything keeps the old behaviour", async () => {
    const { where } = await listed("q=22VV5A1273");
    expect(Object.keys(where[Op.and][0])).toEqual([]); // an Op.or
    expect(where[Op.and][0][Op.or]).toHaveLength(5);
  });

  test("a certificate type narrows to certificate orders of that type", async () => {
    const { res, where } = await listed("cert=OD_Post_Conv");
    expect(res.status).toBe(200);
    expect(where.payment_category).toBe("CERTIFICATE");
    const sub = where[Op.and][0].transaction_id[Op.in];
    expect(sub.val).toBe("(SELECT paymentId FROM certificate_fee_details WHERE certificate_type = 'OD_Post_Conv')");
  });

  test.each(["NOPE", "PC' OR '1'='1", "__proto__", "constructor"])("an unknown certificate type %s is refused", async (cert) => {
    const { res } = await listed(`cert=${encodeURIComponent(cert)}`);
    expect(res.status).toBe(400);
  });

  test("a certificate type with another category is refused; an unknown search-by too", async () => {
    const { res } = await listed("cert=PC&category=ADMISSION");
    expect(res.status).toBe(400);
    const cookie = res.req.getHeader("cookie");
    expect((await request(app).get("/api/admin/payments?q=x&by=email").set("Cookie", cookie)).status).toBe(400);
  });

  test("the CSV takes the same filters", async () => {
    const cookie = cookieOf(await login());
    db.Payment.findAll.mockResolvedValue([]);
    const res = await request(app).get("/api/admin/payments.csv?cert=PC&q=22VV&by=roll").set("Cookie", cookie);
    expect(res.status).toBe(200);
    const where = db.Payment.findAll.mock.calls.at(-1)[0].where;
    expect(where.payment_category).toBe("CERTIFICATE");
    expect(where[Op.and]).toHaveLength(2);
  });
});

describe("re-check with SBI (2 Jan 2027)", () => {
  test("an unreachable SBI gets its own message, and the payment page says how often the portal re-checks", async () => {
    const paymentService = require("../src/services/paymentService");
    user.role = "admin";
    const cookie = cookieOf(await login());
    db.Payment.findOne.mockResolvedValue({ status: "SUCCESS", bankTxnId: "A1", payment_mode: "DC" });
    paymentService.verifyTransactionWithBank.mockRejectedValueOnce(Object.assign(new Error("SBI status service unreachable"), { code: "SBI_UNREACHABLE" }));
    let res = await request(app).post("/api/admin/payments/JNTUGVabc1/verify").set("Cookie", cookie).set("X-Admin-Request", "1");
    expect(res.body.error).toMatch(/did not answer \(network\)/);
    paymentService.verifyTransactionWithBank.mockRejectedValueOnce(new Error("Bank inquiry did not confirm the original order"));
    res = await request(app).post("/api/admin/payments/JNTUGVabc1/verify").set("Cookie", cookie).set("X-Admin-Request", "1");
    expect(res.body.error).toBe("SBI could not confirm the order right now.");
    db.Payment.findOne.mockResolvedValue({ merchantTxnId: "JNTUGVabc1", transaction_id: 9, payment_category: "ADMISSION", status: "SUCCESS", amount: "100.00", gateway_response: null });
    res = await request(app).get("/api/admin/payments/JNTUGVabc1").set("Cookie", cookie);
    expect(res.body.recheck).toEqual({ hours: 2, days: 10 });
  });
});

describe("expired orders left out; reference numbers as text in the CSV (2 Jan 2027)", () => {
  const { Op } = require("sequelize");

  test("the payments list and its totals leave out EXPIRED; asking for EXPIRED is refused", async () => {
    user.role = "viewer";
    const cookie = cookieOf(await login());
    db.Payment.findAndCountAll.mockResolvedValue({ rows: [], count: 0 });
    db.Payment.findAll.mockResolvedValue([]);
    expect((await request(app).get("/api/admin/payments").set("Cookie", cookie)).status).toBe(200);
    expect(db.Payment.findAndCountAll.mock.calls.at(-1)[0].where.status).toEqual({ [Op.ne]: "EXPIRED" });
    expect(db.Payment.findAll.mock.calls[0][0].where.status).toEqual({ [Op.ne]: "EXPIRED" }); // totals by status
    expect((await request(app).get("/api/admin/payments?status=FAILED").set("Cookie", cookie)).status).toBe(200);
    expect(db.Payment.findAndCountAll.mock.calls.at(-1)[0].where.status).toBe("FAILED");
    expect((await request(app).get("/api/admin/payments?status=EXPIRED").set("Cookie", cookie)).status).toBe(400);
  });

  test("the CSV leaves out EXPIRED, and keeps the ATRN and long numbers as text", async () => {
    const cookie = cookieOf(await login());
    db.Payment.findAll.mockResolvedValue([{ createdAt: new Date("2027-01-02T09:10:00Z"), merchantTxnId: "JNTUGVc78e1", bankTxnId: "1787476860933", status: "SUCCESS", amount: "3150.00",
      payment_mode: "DC", payment_category: "ADMISSION", payment_type: "ADMISSION", course: null, partner_id: null, partner_ref: "000123",
      student_roll: "202612345678", student_name: "N", remarks: "=HYPERLINK(1)", is_test: 0, gateway_response: JSON.stringify({ statusDescription: "Payment In Clearing" }), transaction_id: 1 },
    { createdAt: new Date("2027-01-02T09:10:00Z"), merchantTxnId: "JNTUGVc78e2", bankTxnId: "12345", status: "FAILED", amount: "100.00",
      payment_mode: null, payment_category: "ADMISSION", payment_type: "ADMISSION", course: null, partner_id: null, partner_ref: "R1",
      student_roll: "21X", student_name: "M", remarks: null, is_test: 0, gateway_response: null, transaction_id: 2 }]);
    const res = await request(app).get("/api/admin/payments.csv").set("Cookie", cookie);
    expect(res.status).toBe(200);
    expect(db.Payment.findAll.mock.calls.at(-1)[0].where.status).toEqual({ [Op.ne]: "EXPIRED" });
    const [head, one, two] = res.text.replace(/^\uFEFF/, "").split("\r\n");
    const cols = head.split(",");
    expect(cols[2]).toBe("ATRN"); // the header itself is not wrapped
    const at = name => cols.indexOf(name);
    const cellsOf = line => line.match(/("([^"]|"")*"|[^,]*)(,|$)/g).map(c => c.replace(/,$/, ""));
    const a = cellsOf(one), b = cellsOf(two);
    expect(a[at("ATRN")]).toBe('"=""1787476860933"""');
    expect(a[at("Roll / application no.")]).toBe('"=""202612345678"""'); // 12 digits
    expect(a[at("Partner ref")]).toBe('"=""000123"""'); // leading zero kept
    expect(a[at("Amount")]).toBe("3150.00"); // amounts stay numbers
    expect(a[at("Remarks")]).toBe("'=HYPERLINK(1)"); // formulas still neutralised
    expect(b[at("ATRN")]).toBe('"=""12345"""'); // the ATRN is text even when short
    expect(b[at("Roll / application no.")]).toBe("21X");
  });

  test("overview and reports count no EXPIRED orders", async () => {
    user.role = "viewer";
    const cookie = cookieOf(await login());
    db.Payment.findAll.mockResolvedValue([]);
    db.Payment.count.mockResolvedValue(0);
    db.sequelize.query.mockResolvedValue([{}]);
    await request(app).get("/api/admin/overview").set("Cookie", cookie);
    for (const [arg] of db.Payment.findAll.mock.calls) expect(arg.where.status).toEqual({ [Op.ne]: "EXPIRED" });
    db.sequelize.query.mockClear();
    db.sequelize.query.mockResolvedValue([]);
    await request(app).get("/api/admin/reports").set("Cookie", cookie);
    const sqls = db.sequelize.query.mock.calls.map(c => c[0]).filter(s => !/status\s*=\s*'SUCCESS' AND/.test(s));
    expect(sqls.length).toBeGreaterThan(3);
    for (const s of sqls) expect(s).toMatch(/status <> 'EXPIRED'/);
  });
});

describe("payout categories and asking SBI for the payout status (2 Jan 2027)", () => {
  const paymentService = require("../src/services/paymentService");
  const gr = d => JSON.stringify({ statusDescription: d });

  test("the payments list gives paid out, awaiting payout and in process totals", async () => {
    user.role = "viewer";
    const cookie = cookieOf(await login());
    db.Payment.findAndCountAll.mockResolvedValue({ rows: [], count: 0 });
    db.Payment.findAll.mockImplementation(async q => (q.group?.[0]?.val === "category"
      ? [{ category: "PAID_OUT", n: "205", amount: "444302.00" }, { category: "IN_PROCESS", n: "14", amount: "54300.00" }] : []));
    let res = await request(app).get("/api/admin/payments").set("Cookie", cookie);
    expect(res.body.payout).toEqual({ PAID_OUT: { count: 205, amount: 444302 }, AWAITING_PAYOUT: { count: 0, amount: 0 }, IN_PROCESS: { count: 14, amount: 54300 } });
    const call = db.Payment.findAll.mock.calls.find(([q]) => q.group?.[0]?.val === "category")[0];
    expect(call.where.status).toBe("SUCCESS");
    db.Payment.findAll.mockClear();
    res = await request(app).get("/api/admin/payments?status=FAILED").set("Cookie", cookie);
    expect(res.body.payout.PAID_OUT.count).toBe(0); // a list of failed orders has no payouts
    expect(db.Payment.findAll.mock.calls.find(([q]) => q.group?.[0]?.val === "category")).toBeUndefined();
    expect((await request(app).get("/api/admin/payments?stage=NOT_PAID_OUT").set("Cookie", cookie)).status).toBe(200);
    db.Payment.findAll.mockReset();
  });

  test("reports group SBI stages into the three categories", async () => {
    user.role = "viewer";
    const cookie = cookieOf(await login());
    db.sequelize.query.mockImplementation(async sql => (/GROUP BY stage/.test(sql)
      ? [{ stage: "Transaction Paid Out", orders: 184, amount: "409152.00" }, { stage: "Transaction Settled", orders: 21, amount: "35150.00" },
         { stage: "Payment In Clearing", orders: 13, amount: "51150.00" }, { stage: "Payment Success", orders: 1, amount: "3150.00" }] : []));
    const res = await request(app).get("/api/admin/reports").set("Cookie", cookie);
    expect(res.body.byPayout).toEqual({ PAID_OUT: { count: 184, amount: 409152 }, AWAITING_PAYOUT: { count: 21, amount: 35150 }, IN_PROCESS: { count: 14, amount: 54300 } });
    db.sequelize.query.mockReset();
  });

  test("ask SBI now: re-checks orders not paid out, says what moved, one run at a time and not twice within 2 minutes", async () => {
    user.role = "admin";
    const cookie = cookieOf(await login());
    const { Op } = require("sequelize");
    db.Payment.findAll.mockResolvedValue([{ merchantTxnId: "JNTUGVs1", amount: "650.00", gateway_response: gr("Transaction Settled") },
      { merchantTxnId: "JNTUGVs2", amount: "2150.00", gateway_response: gr("Payment In Clearing") }, { merchantTxnId: "JNTUGVs3", amount: "100.00", gateway_response: gr("Payment In Clearing") }]);
    db.Payment.count.mockResolvedValue(3);
    paymentService.verifyTransactionWithBank.mockResolvedValueOnce({}).mockResolvedValueOnce({}).mockRejectedValueOnce(new Error("down"));
    db.Payment.findOne.mockResolvedValueOnce({ gateway_response: gr("Transaction Paid Out") }).mockResolvedValueOnce({ gateway_response: gr("Transaction Paid Out") });
    const res = await request(app).post("/api/admin/payments/payout-check").set("Cookie", cookie).set("X-Admin-Request", "1");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ checked: 3, failed: 1, nowPaidOut: 2, nowPaidOutAmount: 2800, moved: { "AWAITING_PAYOUT->PAID_OUT": 1, "IN_PROCESS->PAID_OUT": 1 }, remaining: 0 });
    const where = db.Payment.findAll.mock.calls.at(-1)[0].where;
    expect(where.status).toBe("SUCCESS");
    expect(where[Op.and][0].val).toMatch(/NOT IN \('Transaction Paid Out'\)$/);
    expect(db.AdminAudit.create).toHaveBeenCalledWith(expect.objectContaining({ action: "payment.payout_check" }));
    const again = await request(app).post("/api/admin/payments/payout-check").set("Cookie", cookie).set("X-Admin-Request", "1");
    expect(again.status).toBe(429);
  });

  test("a viewer cannot ask SBI for the payout status", async () => {
    user.role = "viewer";
    const cookie = cookieOf(await login());
    expect((await request(app).post("/api/admin/payments/payout-check").set("Cookie", cookie).set("X-Admin-Request", "1")).status).toBe(403);
  });
});
