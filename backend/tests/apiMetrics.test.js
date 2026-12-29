// API hits and misses: the requested address of each miss (api_misses) and the filled chart buckets.
jest.mock("../src/models", () => ({ sequelize: { query: jest.fn(async () => []) }, ApiMetric: { destroy: jest.fn() }, ApiMiss: { destroy: jest.fn() }, Sequelize: { Op: require("sequelize").Op } }));
const db = require("../src/models");
const metrics = require("../src/services/apiMetrics");
const { _fillBuckets: fill } = require("../src/controllers/adminController");

beforeEach(() => { jest.clearAllMocks(); metrics._pending.clear(); metrics._misses.clear(); });

describe("miss addresses", () => {
  test("matched routes are stored by pattern, unknown ones by path without the query string", () => {
    expect(metrics.missPath({ baseUrl: "/api/payment", route: { path: "/status/:merchantTxnId" }, originalUrl: "/api/payment/status/JNTUGVabc" }))
      .toBe("/api/payment/status/:merchantTxnId");
    expect(metrics.missPath({ originalUrl: "/api/.env?token=secret#x" })).toBe("/api/.env");
    expect(metrics.missPath({ originalUrl: "/api/" + "a".repeat(300) })).toHaveLength(121);
    expect(metrics.missPath({ originalUrl: "/api/x\ny" })).toBe("/api/x?y");
  });

  test("written per hour, method and path; a flood beyond 500 addresses is counted as one row", async () => {
    const time = Date.parse("2026-12-29T06:07:57Z");
    for (let i = 0; i < 502; i += 1) metrics.recordMiss({ time, method: "GET", path: `/api/scan${i}`, route: "unmatched", status: 404, code: "NOT_FOUND" });
    metrics.recordMiss({ time, method: "GET", path: "/api/scan0", route: "unmatched", status: 404, code: "NOT_FOUND" });
    await metrics.flush();
    const [sql, { replacements }] = db.sequelize.query.mock.calls[0];
    expect(sql).toMatch(/INSERT INTO api_misses/);
    const rows = []; for (let i = 0; i < replacements.length; i += 8) rows.push(replacements.slice(i, i + 8));
    expect(rows).toHaveLength(501);
    expect(rows.find(r => r[2] === "/api/scan0")).toEqual([new Date("2026-12-29T06:00:00Z"), "GET", "/api/scan0", "unmatched", "", 404, "NOT_FOUND", 2]);
    expect(rows.find(r => r[2] === "(other addresses)")[7]).toBe(2);
    expect(metrics._misses.size).toBe(0);
  });

  test("answered requests leave no address", () => {
    const res = { statusCode: 200, on: (e, f) => f(), json: () => {} };
    metrics.middleware({ originalUrl: "/api/system/health", baseUrl: "/api/system", route: { path: "/health" }, method: "GET", get: () => "" }, res, () => {});
    expect(metrics._misses.size).toBe(0);
    expect(metrics._pending.size).toBe(1);
  });
});

describe("chart buckets", () => {
  const NOW = Date.parse("2026-12-29T16:20:00Z");
  test("24 hours: every UTC hour, 0 where nothing was recorded", () => {
    const out = fill([{ bucket: "2026-12-29T06:00:00.000Z", hits: 93, misses: 69 }], 24, NOW);
    expect(out).toHaveLength(24);
    expect(out[0].bucket).toBe("2026-12-28T17:00:00.000Z");
    expect(out.at(-1).bucket).toBe("2026-12-29T16:00:00.000Z");
    expect(out.find(r => r.bucket === "2026-12-29T06:00:00.000Z")).toMatchObject({ hits: 93, misses: 69 });
    expect(out.filter(r => r.hits === 0)).toHaveLength(23);
  });
  test("7 days: every IST date up to today", () => {
    const out = fill([], 168, NOW);
    expect(out.at(-1).bucket).toBe("2026-12-29");
    expect(out[0].bucket).toBe("2026-12-22");
    expect(new Set(out.map(r => r.bucket)).size).toBe(out.length);
  });
});
