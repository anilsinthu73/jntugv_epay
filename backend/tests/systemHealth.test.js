// GET /api/system/health-full opens a database connection, so it has its own per-address limit.
jest.mock("../src/models", () => ({ sequelize: { authenticate: jest.fn().mockResolvedValue() } }));
jest.mock("../src/services/maintenance", () => ({ status: () => ({}), announcement: () => null, guard: (req, res, next) => next() }));

const express = require("express");
const request = require("supertest");

const app = express();
app.use("/api/system", require("../src/routes/system"));

test("the full health check answers 30 times a minute per address, then 429", async () => {
  for (let i = 0; i < 30; i++) {
    const res = await request(app).get("/api/system/health-full");
    expect(res.status).toBe(200);
  }
  const limited = await request(app).get("/api/system/health-full");
  expect(limited.status).toBe(429);
  expect(limited.body.code).toBe("RATE_LIMITED");
  // The plain health check (no database) is not limited.
  expect((await request(app).get("/api/system/health")).status).toBe(200);
});
