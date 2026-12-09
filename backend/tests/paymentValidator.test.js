const fs = require("fs");
const path = require("path");
const { PaymentInitiateSchema, EXAMINATION_FEES, CERTIFICATE_FEES, CATALOG } = require("../src/validators/paymentValidator");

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
    course: "BTECH",
    year: "I",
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
    course: "BTECH",
    year: "I",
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
  payment_category: "CERTIFICATE", payment_subtype, course: "BTECH",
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

// ---- Programme catalog rules (src/config/programmes.json) ----
const base = { student_roll: "TEST001", student_name: "Test Student" };
const exam = extra => PaymentInitiateSchema.safeParse({
  ...base, amount: EXAMINATION_FEES.REGULAR, payment_category: "UNIVERSITY_EXAMINATION", payment_subtype: "REGULAR", ...extra,
});

test.each([
  ["BTECH", "IV", "II"], ["MTECH", "II", "I"], ["MCA", "II", "II"], ["MBA", "I", "I"],
  ["BPHARM", "IV", "II"], ["MPHARM", "II", "II"],
])("accepts a valid %s year %s semester %s examination", (course, year, semester) => {
  expect(exam({ course, year, semester }).success).toBe(true);
});

test.each([["PHARMD", "V"], ["PHARMD_PB", "II"]])("accepts %s year %s on the annual scheme without a semester", (course, year) => {
  const result = exam({ course, year });
  expect(result.success).toBe(true);
  expect(result.data.semester).toBeUndefined();
});

test.each([
  ["MBA year III", { course: "MBA", year: "III", semester: "I" }],
  ["B.Tech year V", { course: "BTECH", year: "V", semester: "I" }],
  ["semester III", { course: "BTECH", year: "I", semester: "III" }],
  ["missing semester", { course: "BTECH", year: "I" }],
  ["Pharm.D internship year", { course: "PHARMD", year: "VI" }],
  ["semester on annual Pharm.D", { course: "PHARMD", year: "I", semester: "I" }],
  ["Ph.D. in the exam route", { course: "PHD", year: "I", semester: "I" }],
  ["unknown programme", { course: "B.Tech (Regular)", year: "I", semester: "I" }],
  ["placeholder college", { course: "BTECH", year: "I", semester: "I", college_code: "UNKNOWN" }],
])("rejects an impossible examination: %s", (_, extra) => {
  expect(exam(extra).success).toBe(false);
});

const admission = extra => PaymentInitiateSchema.safeParse({ ...base, amount: 25000, payment_category: "ADMISSION", ...extra });

test("lateral entry is admitted to year II and stored canonically", () => {
  const result = admission({ course: "BTECH", payment_subtype: "LATERAL" });
  expect(result.success).toBe(true);
  expect(result.data.year).toBe("II");
});

test("regular admission is always year I", () => {
  expect(admission({ course: "MCA" }).data.year).toBe("I");
});

test.each([
  ["lateral entry to MBA", { course: "MBA", payment_subtype: "LATERAL" }],
  ["Ph.D. through admissions", { course: "PHD" }],
  ["unknown programme", { course: "BSC" }],
])("rejects an invalid admission: %s", (_, extra) => {
  expect(admission(extra).success).toBe(false);
});

test("CMM is not issued for Ph.D.", () => {
  const result = PaymentInitiateSchema.safeParse({
    ...base, amount: CERTIFICATE_FEES.CMM, payment_category: "CERTIFICATE", payment_subtype: "CMM", course: "PHD",
  });
  expect(result.success).toBe(false);
});

test("certificate needs the programme studied", () => {
  const result = PaymentInitiateSchema.safeParse({
    ...base, amount: CERTIFICATE_FEES.PC, payment_category: "CERTIFICATE", payment_subtype: "PC",
  });
  expect(result.success).toBe(false);
});

const course = extra => PaymentInitiateSchema.safeParse({ ...base, amount: 5000, payment_category: "PGCP_COURSE", ...extra });

test.each(Object.keys(CATALOG.certificateCourses))("accepts certificate course %s for batch 2026-27", code => {
  expect(course({ course: code, year: "2026-27" }).success).toBe(true);
});

test.each([
  ["unknown course", { course: "MADE-UP", year: "2026-27" }],
  ["bad batch", { course: "CP-CDFCI", year: "2026-28" }],
  ["missing batch", { course: "CP-CDFCI" }],
])("rejects an invalid certificate course payment: %s", (_, extra) => {
  expect(course(extra).success).toBe(false);
});

test("every certificate course has a unique URL slug", () => {
  const slugs = Object.values(CATALOG.certificateCourses).map(c => c.slug);
  expect(new Set(slugs).size).toBe(slugs.length);
  slugs.forEach(slug => expect(slug).toMatch(/^[a-z0-9-]+$/));
});
