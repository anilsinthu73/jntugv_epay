const { rateLimit, clientIp } = require("../src/middleware/rateLimit");

const req = (remote, realIp) => ({ socket: { remoteAddress: remote }, headers: realIp ? { "x-real-ip": realIp } : {} });
const res = () => { const r = { headers: {} }; r.set = (k, v) => { r.headers[k] = v; return r; }; r.status = c => { r.code = c; return r; }; r.json = b => { r.body = b; return r; }; return r; };

test("X-Real-IP is trusted only from the local nginx proxy", () => {
  expect(clientIp(req("127.0.0.1", "203.0.113.9"))).toBe("203.0.113.9");
  expect(clientIp(req("198.51.100.7", "203.0.113.9"))).toBe("198.51.100.7");
});

test("requests over the limit get 429 per client, other clients unaffected", () => {
  const limit = rateLimit({ name: "t", windowMs: 60000, max: 2 });
  const next = jest.fn();
  for (let i = 0; i < 2; i++) limit(req("127.0.0.1", "203.0.113.9"), res(), next);
  const blocked = res();
  limit(req("127.0.0.1", "203.0.113.9"), blocked, next);
  expect(next).toHaveBeenCalledTimes(2);
  expect(blocked.code).toBe(429);
  limit(req("127.0.0.1", "203.0.113.10"), res(), next);
  expect(next).toHaveBeenCalledTimes(3);
});
