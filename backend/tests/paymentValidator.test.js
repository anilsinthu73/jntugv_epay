const fs = require("fs");
const path = require("path");
const { PaymentInitiateSchema, EXAMINATION_FEES, CERTIFICATE_FEES } = require("../src/validators/paymentValidator");

const examinationFees = Object.entries(EXAMINATION_FEES);

test("frontend exam fee chart matches the server schedule", () => {
  const src = fs.readFileSync(path.resolve(__dirname, "../../frontend/src/pages/forms/ExamFeeForm.jsx"), "utf8");
  const chart = src.match(/const feeChart = \{([^}]*)\}/);
  expect(chart).not.toBeNull();
  const frontend = Object.fromEntries([...chart[1].matchAll(/(\w+):\s*(\d+(?:\.\d+)?)/g)].map(([, k, v]) => [k, Number(v)]));
  expect(frontend).toEqual({ ...EXAMINATION_FEES });
});

test.each(examinationFees)("accepts the configured %s examination fee", (payment_subtype, amount) => {
  const result = PaymentInitiateSchema.safeParse({
    student_roll: "TEST001",
    student_name: "Test Student",
    amount: amount.toFixed(2),
    payment_category: "UNIVERSITY_EXAMINATION",
    payment_subtype,
    semester: "I",
  });

  expect(result.success).toBe(true);
  expect(result.data.amount).toBe(amount);
});

test.each([
  ["REGULAR", 1],
  ["SUPPLEMENTARY", 750],
  ["UNKNOWN", 50],
  [undefined, 750],
])("rejects an invalid examination fee/subtype pair (%s, %s)", (payment_subtype, amount) => {
  const result = PaymentInitiateSchema.safeParse({
    student_roll: "TEST001",
    student_name: "Test Student",
    amount,
    payment_category: "UNIVERSITY_EXAMINATION",
    payment_subtype,
    semester: "I",
  });

  expect(result.success).toBe(false);
});

test("leaves non-examination amount validation unchanged", () => {
  const result = PaymentInitiateSchema.safeParse({
    student_roll: "TEST001",
    student_name: "Test Student",
    amount: 1,
    payment_category: "OTHER_FEE",
  });

  expect(result.success).toBe(true);
});

const chartIn = (file, name) => {
  const src = fs.readFileSync(path.resolve(__dirname, "../../frontend/src/pages/forms", file), "utf8");
  const chart = src.match(new RegExp("const " + name + " = \\{([^}]*)\\}"));
  return Object.fromEntries([...chart[1].matchAll(/(\w+):\s*(\d+(?:\.\d+)?)/g)].map(([, k, v]) => [k, Number(v)]));
};

test("frontend certificate fee chart matches the server schedule", () => {
  expect(chartIn("CertificatesForm.jsx", "certFees")).toEqual({ ...CERTIFICATE_FEES });
});

const certificate = (payment_subtype, amount) => PaymentInitiateSchema.safeParse({
  student_roll: "TEST001", student_name: "Test Student", amount,
  payment_category: "CERTIFICATE", payment_subtype,
});

test.each(Object.entries(CERTIFICATE_FEES))("accepts the configured %s certificate fee", (subtype, amount) => {
  expect(certificate(subtype, amount).success).toBe(true);
});

test.each([["OD_Post_Conv", 1], ["PC", 649], ["UNKNOWN", 250], [undefined, 250]])(
  "rejects a tampered certificate fee/type pair (%s, %s)", (subtype, amount) => {
    expect(certificate(subtype, amount).success).toBe(false);
  });

test("rejects text longer than its database column", () => {
  const result = PaymentInitiateSchema.safeParse({
    student_roll: "X".repeat(51), student_name: "Test", amount: 10, payment_category: "OTHER_FEE",
  });
  expect(result.success).toBe(false);
});
