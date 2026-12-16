// Admin panel: sign-in (password + authenticator), sessions, roles, maintenance mode, traffic counts.
// Throwaway partner keys, so the traffic test does not depend on the keys installed on a server.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const KEY_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "admin-keys-"));
process.env.PARTNER_KEYS_DIR = KEY_DIR;
process.env.PARTNER_SPLSUPPLE_RETURN_ORIGIN = "https://exams.example.org";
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
  MaintenanceWindow: mockModel(), NotificationContact: mockModel(), MailLog: mockModel(), ApiMetric: mockModel(),
  sequelize: { query: jest.fn(), fn: jest.fn(), col: jest.fn(), transaction: jest.fn() }, Sequelize: { Op: require("sequelize").Op },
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
  maintenance._setState({ manual: false, window: null, upcoming: [] });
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
    ["get", "/api/admin/overview"], ["get", "/api/admin/reports"], ["get", "/api/admin/reports.csv"], ["get", "/api/admin/metrics"],
    ["get", "/api/admin/partners"], ["get", "/api/admin/maintenance"], ["get", "/api/admin/contacts"], ["get", "/api/admin/audit"],
    ["post", "/api/admin/payments/JNTUGVspl1/verify"], ["post", "/api/admin/maintenance"],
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
