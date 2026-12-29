// Partner portals own and validate their fee amounts. The payment portal takes the signed amount as sent,
// freezes it on the order and sends exactly that to SBI. This portal's own forms keep the fee tables.
const { Sequelize, DataTypes } = require("sequelize");
const { PaymentInitiateSchema, PartnerInitiateSchema } = require("../src/validators/paymentValidator");

const base = { student_roll: "22ZZ1A0501", student_name: "Test Student", email: "s@example.org", mobile: "9876543210" };
const certificate = extra => ({ ...base, course: "BTECH", payment_category: "CERTIFICATE", payment_type: "CERTIFICATE", payment_subtype: "PC", ...extra });
const special = extra => ({ ...base, course: "BTECH", payment_category: "SPECIAL_SUPPLEMENTARY", payment_subtype: "SUBJECT", subject_count: 3, regulation: "R19", ...extra });
const programme = extra => ({ ...base, student_roll: "CPDFCI-2027-0001", course: "CPDFCI", payment_category: "PROGRAMME", payment_subtype: "REGISTRATION", ...extra });
const issues = (schema, data) => { const r = schema.safeParse(data); return r.success ? [] : r.error.issues.map(i => i.path.join(".")); };

describe("certificate types (29 Dec 2026: all CMS certificate services)", () => {
  const NEW = ["MOI", "INTL_VERIFICATION", "WES_POSTAL", "PC_CORRECTION", "CMM_CORRECTION", "MIGRATION_CORRECTION", "OD_CORRECTION",
    "DUPLICATE_PC", "SECOND_DUPLICATE_PC", "DUPLICATE_CMM", "SECOND_DUPLICATE_CMM", "DUPLICATE_OD", "DUPLICATE_MIGRATION",
    "CERT_VERIFICATION", "CGPA_PERCENTAGE", "MARKS_MEMO_CORRECTION", "DUPLICATE_MARKS_MEMO"];
  const OLD = ["OD_Post_Conv", "OD_Pre_Conv", "PC", "CMM", "MIGRATION", "TRANSCRIPTS"];

  test.each([...OLD, ...NEW])("partner EXAMS may send %s, at the amount it signs", subtype => {
    expect(issues(PartnerInitiateSchema, certificate({ payment_subtype: subtype, amount: 650 }))).toEqual([]);
  });

  test("variable amounts are taken as signed (OD after convocation, transcripts, marks memos)", () => {
    for (const [subtype, amount] of [["OD_Post_Conv", 1650], ["OD_Post_Conv", 2150], ["TRANSCRIPTS", 300], ["MARKS_MEMO_CORRECTION", 1150], ["DUPLICATE_MARKS_MEMO", 1650]]) {
      expect(PartnerInitiateSchema.parse(certificate({ payment_subtype: subtype, amount })).amount).toBe(amount);
    }
  });

  test.each(NEW)("this portal's own forms do not take %s", subtype => {
    expect(issues(PaymentInitiateSchema, certificate({ payment_subtype: subtype, amount: 650 }))).toContain("payment_subtype");
  });

  test.each(["NOPE", "constructor", "toString", "__proto__", "moi", ""])("unknown type %p is refused", subtype => {
    expect(issues(PartnerInitiateSchema, certificate({ payment_subtype: subtype, amount: 650 }))).toContain("payment_subtype");
  });

  test("the course list is unchanged (BBA and BCA are not accepted)", () => {
    expect(issues(PartnerInitiateSchema, certificate({ payment_subtype: "MOI", amount: 650, course: "BBA" }))).toContain("course");
    expect(issues(PartnerInitiateSchema, certificate({ payment_subtype: "MOI", amount: 650, course: "PHD" }))).toEqual([]);
    expect(issues(PartnerInitiateSchema, certificate({ payment_subtype: "CMM", amount: 650, course: "PHD" }))).toContain("payment_subtype");
  });
});

describe("partner amounts", () => {
  test.each([
    ["certificate", certificate({ amount: 300 })],
    ["special supplementary", special({ amount: 21000 })],
    ["programme", programme({ amount: 750.5 })],
    ["a large amount", special({ amount: 9999999.99 })],
  ])("a partner's %s amount is accepted as signed", (name, data) => {
    const parsed = PartnerInitiateSchema.parse(data);
    expect(parsed.amount).toBe(data.amount);
  });

  test("the portal's own forms still need the fee-table amount", () => {
    expect(issues(PaymentInitiateSchema, certificate({ amount: 300 }))).toEqual(["amount"]);
    expect(issues(PaymentInitiateSchema, certificate({ amount: 250 }))).toEqual([]);
    expect(issues(PaymentInitiateSchema, special({ amount: 21000 }))).toEqual(["amount"]);
  });

  test.each([[0], [-5], [1.234], ["abc"], [100000000]])("amount %p is refused for partners too", amount => {
    expect(issues(PartnerInitiateSchema, certificate({ amount }))).toContain("amount");
  });

  test("every other rule still applies to partner requests", () => {
    expect(issues(PartnerInitiateSchema, certificate({ amount: 300, payment_subtype: "NOPE" }))).toContain("payment_subtype");
    expect(issues(PartnerInitiateSchema, special({ amount: 21000, regulation: undefined }))).toContain("regulation");
    expect(issues(PartnerInitiateSchema, special({ amount: 21000, subject_count: undefined }))).toContain("subject_count");
    expect(issues(PartnerInitiateSchema, programme({ amount: 500, student_roll: "X1" }))).toContain("student_roll");
  });

  test("special supplementary remarks describe the subjects, not our fee", () => {
    expect(PartnerInitiateSchema.parse(special({ amount: 21000 })).remarks).toBe("3 subjects; R19");
    expect(PaymentInitiateSchema.parse(special({ amount: 22500 })).remarks).toBe("3 subjects x Rs.7500; R19");
  });
});

describe("frozen order fields", () => {
  const sequelize = new Sequelize("x", "x", "x", { dialect: "mysql", logging: false });
  const Payment = require("../src/models/payment")(sequelize, DataTypes);

  test.each([["amount"], ["currency"], ["partner_ref"], ["is_test"], ["merchantTxnId"]])("a bulk update of %s is refused", async field => {
    await expect(Payment.runHooks("beforeBulkUpdate", { attributes: { status: "SUCCESS", [field]: "x" } })).rejects.toMatchObject({ code: "PAYMENT_FROZEN" });
  });

  test("status, ATRN, pay mode and SBI's reply can still change", async () => {
    await expect(Payment.runHooks("beforeBulkUpdate", { attributes: { status: "SUCCESS", bankTxnId: "1", payment_mode: "UPI", gateway_response: "{}" } })).resolves.not.toThrow;
  });

  test("an instance update of the amount is refused", async () => {
    const order = Payment.build({ merchantTxnId: "JNTUGVa1", payment_category: "CERTIFICATE", student_roll: "r", student_name: "n", amount: 250 }, { isNewRecord: false });
    order.changed("amount", false);
    order.amount = 1;
    await expect(Payment.runHooks("beforeUpdate", order)).rejects.toMatchObject({ code: "PAYMENT_FROZEN" });
  });
});
