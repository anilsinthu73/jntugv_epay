const { hostedFormKey, livePaymentsEnabled, validateProductionConfig } = require("../src/config/production");
const valid = () => ({
  DB_HOST: "db",
  DB_USER: "epay",
  DB_NAME: "epay",
  SBI_MERCHANT_ID: "merchant",
  SBI_MERCHANT_KEY: "merchant-key",
  SBI_ENCRYPTION_KEY: "merchant-encryption-key-0123456789ab=",
  RECEIPT_SIGNING_KEY: "a".repeat(32),
  SBI_ENVIRONMENT: "LIVE",
  PAYMENTS_ENABLED: "true",
  APP_BASE_URL: "https://pay.example.org",
  API_URL: "https://pay.example.org/api",
  SBI_PUSH_URL: "https://pay.example.org/api/payment/callback",
  RETURN_URL: "https://pay.example.org/api/payment/return",
});
test("accepts complete production configuration and maintenance mode", () => {
  expect(() => validateProductionConfig(valid())).not.toThrow();
  expect(() =>
    validateProductionConfig({ ...valid(), PAYMENTS_ENABLED: "false" }),
  ).not.toThrow();
});
test.each([
  [{ PAYMENTS_ENABLED: "true", SBI_ENVIRONMENT: "LIVE" }, true],
  [{ PAYMENTS_ENABLED: "false", SBI_ENVIRONMENT: "LIVE" }, false],
  [{ PAYMENTS_ENABLED: "true", SBI_ENVIRONMENT: "SANDBOX" }, false],
])("live payment gate follows both runtime flags", (env, expected) => {
  expect(livePaymentsEnabled(env)).toBe(expected);
});
test.each([
  { SBI_ENVIRONMENT: "SANDBOX" },
  { RECEIPT_SIGNING_KEY: "" },
  { SBI_PUSH_URL: "http://pay.example.org" },
  { RETURN_URL: "https://test.epay.sbiuat.bank.in" },
])("rejects invalid production configuration: %j", (patch) => {
  expect(() => validateProductionConfig({ ...valid(), ...patch })).toThrow();
});
const { feeInstruction } = require("../src/utils/feeSettlement");
test.each(["HOSTEL_FEE", "AFFILIATION", "OTHER_FEE"])(
  "unconfigured settlement fails closed for %s",
  (payment_category) => {
    expect(() => feeInstruction({ payment_category, amount: "250" })).toThrow(
      "Settlement",
    );
  },
);

test("degree certificates settle to the examination account and ignore client settlement overrides", () => {
  const previous = process.env.SBI_SETTLEMENT_EXAMS;
  process.env.SBI_SETTLEMENT_EXAMS = "1234567890";
  try {
    expect(
      feeInstruction({
        payment_category: "CERTIFICATE",
        course: "BTECH",
        amount: "250.00",
        multiAccountInstructionDtls: "250.00|INR|untrusted",
      }),
    ).toBe("250.00|INR|1234567890");
  } finally {
    if (previous === undefined) delete process.env.SBI_SETTLEMENT_EXAMS;
    else process.env.SBI_SETTLEMENT_EXAMS = previous;
  }
});

test("examination fees have no settlement route", () => {
  expect(() => feeInstruction({ payment_category: "UNIVERSITY_EXAMINATION", course: "BTECH", amount: "7" })).toThrow("Unsupported");
});

test("encryption key is read from SBI_ENCRYPTION_KEY only", () => {
  expect(hostedFormKey({ SBI_ENCRYPTION_KEY: " mek-value-0123456789 " })).toBe("mek-value-0123456789");
  expect(hostedFormKey({ SBI_MERCHANT_KEY: "x", SBI_ENCRYPTION_KEY_BASE64: "old-name-0123456789" })).toBe("");
});

test("refuses to start without a usable SBI_ENCRYPTION_KEY", () => {
  expect(() => validateProductionConfig(valid())).not.toThrow();
  expect(() => validateProductionConfig({ ...valid(), SBI_ENCRYPTION_KEY: "" })).toThrow("SBI_ENCRYPTION_KEY");
  expect(() => validateProductionConfig({ ...valid(), SBI_ENCRYPTION_KEY: "short" })).toThrow("at least 16");
});

test("CPDFCI programme fees settle to SBI_SETTLEMENT_CPDFCI and fail closed until it is set", () => {
  const previous = process.env.SBI_SETTLEMENT_CPDFCI;
  try {
    delete process.env.SBI_SETTLEMENT_CPDFCI;
    expect(() => feeInstruction({ payment_category: "PROGRAMME", course: "CPDFCI", amount: 500 })).toThrow("Settlement");
    process.env.SBI_SETTLEMENT_CPDFCI = "1234567891";
    expect(feeInstruction({ payment_category: "PROGRAMME", course: "CPDFCI", amount: 500 })).toBe("500|INR|1234567891");
    expect(() => feeInstruction({ payment_category: "PROGRAMME", course: "cp|dfci", amount: 500 })).toThrow("Unsupported");
  } finally {
    if (previous === undefined) delete process.env.SBI_SETTLEMENT_CPDFCI;
    else process.env.SBI_SETTLEMENT_CPDFCI = previous;
  }
});
