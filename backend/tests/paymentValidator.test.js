const { PaymentInitiateSchema, PartnerFieldsSchema, CERTIFICATE_FEES, CATALOG } = require("../src/validators/paymentValidator");

test("examination fees are no longer accepted on this portal", () => {
  const result = PaymentInitiateSchema.safeParse({
    student_roll: "TEST001", student_name: "Test Student", amount: 750,
    payment_category: "UNIVERSITY_EXAMINATION", payment_subtype: "REGULAR", course: "BTECH", year: "I", semester: "I",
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

test.each([["EXM/2026/000123", true], ["A1", true], ["bad ref with spaces", false], ["x".repeat(65), false], ["", false]])(
  "partner_ref %j valid: %s", (ref, ok) => {
    expect(PartnerFieldsSchema.safeParse({ partner_ref: ref, return_url: "https://exams.jntugv.edu.in/r" }).success).toBe(ok);
  });
