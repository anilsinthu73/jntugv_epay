// Partner network allowlist: which server addresses may call the partner API.
const source = require("../src/utils/partnerSource");

afterEach(() => {
  delete process.env.PARTNER_EXAMS_ALLOWED_IPS;
  delete process.env.PARTNER_IP_ALLOWLIST_MODE;
  source.reset();
});

test("no allowlist: not restricted", () => {
  expect(source.allowed("EXAMS", "203.0.113.9")).toBeNull();
  expect(source.checkSource("EXAMS", "203.0.113.9")).toEqual({ refuse: false, allowed: null });
});

test.each([
  ["203.0.113.10", true], ["::ffff:203.0.113.10", true], ["203.0.113.11", false],
  ["10.20.30.40", true], ["10.20.31.1", false], ["2001:db8:1::5", true], ["2001:db9::1", false], ["not-an-ip", false],
])("address %s allowed: %p", (ip, expected) => {
  process.env.PARTNER_EXAMS_ALLOWED_IPS = "203.0.113.10, 10.20.30.0/24 2001:db8::/32";
  expect(source.allowed("EXAMS", ip)).toBe(expected);
});

test("entries that are not addresses are ignored and reported", () => {
  process.env.PARTNER_EXAMS_ALLOWED_IPS = "203.0.113.10, exams.jntugv.edu.in, 10.0.0.0/40";
  expect(source.describe("EXAMS")).toMatchObject({ allowed: ["203.0.113.10"], invalid: ["exams.jntugv.edu.in", "10.0.0.0/40"], mode: "log" });
});

test("log mode accepts other addresses; enforce mode refuses them", () => {
  process.env.PARTNER_EXAMS_ALLOWED_IPS = "203.0.113.10";
  expect(source.checkSource("EXAMS", "198.51.100.20")).toEqual({ refuse: false, allowed: false });
  process.env.PARTNER_IP_ALLOWLIST_MODE = "enforce";
  expect(source.checkSource("EXAMS", "198.51.100.20")).toEqual({ refuse: true, allowed: false });
  expect(source.checkSource("EXAMS", "203.0.113.10")).toEqual({ refuse: false, allowed: true });
  expect(source.describe("EXAMS").recent).toEqual([expect.objectContaining({ address: "198.51.100.20", refused: 1, allowed: false, verified: false })]);
});

test("verified calls are remembered per address, most recent first", () => {
  process.env.PARTNER_EXAMS_ALLOWED_IPS = "203.0.113.10";
  source.noteVerified("EXAMS", "203.0.113.10", true);
  source.noteVerified("EXAMS", "198.51.100.20", false);
  source.noteVerified("EXAMS", "203.0.113.10", true);
  expect(source.describe("EXAMS").recent.map(s => [s.address, s.calls, s.allowed])).toEqual([["203.0.113.10", 2, true], ["198.51.100.20", 1, false]]);
});
