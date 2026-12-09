const { z } = require("zod");
const CATALOG = require("../config/programmes.json");

const ROMAN = ["I", "II", "III", "IV", "V", "VI"];
const PROGRAMMES = CATALOG.programmes;
const CERT_COURSES = CATALOG.certificateCourses;
const DEGREE_DOCUMENTS = CATALOG.degreeDocuments;
// Batch / academic year like "2026-27": the second part must be the next year.
const isAcademicYear = v => {
    const m = /^(20\d{2})-(\d{2})$/.exec(v || "");
    return Boolean(m) && (Number(m[1]) + 1) % 100 === Number(m[2]);
};
// Words that forms used to send when a value was unknown; never store them as data.
const PLACEHOLDER = /^(unknown|n\/?a|null|undefined|-+)$/i;

// Exam fee schedule (authoritative). Must equal feeChart in frontend/src/pages/forms/ExamFeeForm.jsx.
// TEMPORARY low amounts for live SBI testing; real fees are
// REGULAR 750, SUPPLEMENTARY 360, REVALUATION 1000, RC 300, SHORT_MEMO 50, SPECIAL_SUPPLY 950.
const EXAMINATION_FEES = Object.freeze({
    REGULAR: 7,
    SUPPLEMENTARY: 1,
    REVALUATION: 1,
    RC: 5,
    SHORT_MEMO: 50,
    SPECIAL_SUPPLY: 9,
});

// Certificate fee schedule (authoritative). Must equal certFees in
// frontend/src/pages/forms/CertificatesForm.jsx. Confirm amounts with the Examination branch / Finance.
const CERTIFICATE_FEES = Object.freeze({
    OD_Post_Conv: 1500,
    OD_Pre_Conv: 3500,
    PC: 250,
    CMM: 250,
    MIGRATION: 600,
    TRANSCRIPTS: 1000,
});

// Optional text field capped at its database column size (see src/models).
const text = (max) => z.string().trim().max(max).optional();

const PaymentInitiateSchema = z.object({
    // Required Base Fields for Payment ID creation
    student_roll: z.string().trim().min(1, "Student Roll Number is required").max(50),
    student_name: z.string().trim().min(1).max(100).regex(/^[^|\r\n]+$/, "Invalid character in name"),
    amount: z.union([z.string(), z.number()]).transform(String)
      .pipe(z.string().regex(/^\d{1,8}(?:\.\d{1,2})?$/, "Enter a valid INR amount"))
      .transform(Number).pipe(z.number().positive()),
    payment_category: z.enum([
        "UNIVERSITY_EXAMINATION",
        "PHD_FEE",
        "CERTIFICATE",
        "PGCP_COURSE",
        "ADMISSION",
        "AFFILIATION",
        "HOSTEL_FEE",
        "OTHER_FEE"
    ]),
    payment_type: text(100),

    email: z.string().trim().max(100).email().optional().or(z.literal("")),
    mobile: z.string().regex(/^[0-9]{10}$/).optional().or(z.literal("")),

    // Contextual fields (depend on payment category); limits match the payments table
    father_name: text(150),
    study_status: text(100),
    year: text(20),
    semester: text(20),
    college_code: text(50),
    college_name: text(255),
    branch_code: text(50),
    branch_name: text(150),
    course: text(100),
    roll_number: text(50),

    // Category-specific details (fee detail tables)
    payment_subtype: text(100), // exam_type, certificate_type, affiliation_type
    remarks: text(255),
    department: text(255),
    fee_type: text(255),
    approval_letter_ref: text(255),
    admission_ref: text(255),
    branch: text(255),
    category: text(255),
    gender: text(20),
    dob: text(20),
    aadhar: text(14),
    address: text(1000),
    // SBI gateway parameters (merchant ID, return URLs, split instructions, paymode, etc.)
    // are deliberately not accepted from the browser: the server builds them from .env.
}).superRefine((data, ctx) => {
    const issue = (path, message) => ctx.addIssue({ code: z.ZodIssueCode.custom, message, path: [path] });

    for (const field of ["college_code", "college_name", "branch_code", "branch_name", "course", "branch", "year", "semester"]) {
        if (data[field] && PLACEHOLDER.test(data[field])) issue(field, `Enter a real ${field.replace("_", " ")} or leave it out`);
    }

    if (data.payment_category === "UNIVERSITY_EXAMINATION") {
        const programme = PROGRAMMES[data.course];
        if (!programme || programme.examYears < 1) {
            issue("course", "Select a valid programme for the examination");
        } else {
            if (!ROMAN.slice(0, programme.examYears).includes(data.year)) {
                issue("year", `${programme.name} examinations are held for years I to ${ROMAN[programme.examYears - 1]} only`);
            }
            if (programme.scheme === "semester" && !["I", "II"].includes(data.semester)) {
                issue("semester", "Select semester I or II");
            }
            if (programme.scheme === "annual" && data.semester) {
                issue("semester", `${programme.name} follows the annual scheme; do not select a semester`);
            }
        }
        if (!Object.hasOwn(EXAMINATION_FEES, data.payment_subtype)) {
            issue("payment_subtype", "Select a valid examination fee type");
        } else if (data.amount !== EXAMINATION_FEES[data.payment_subtype]) {
            issue("amount", "Examination fee does not match the selected fee type");
        }
    }

    if (data.payment_category === "ADMISSION") {
        const programme = PROGRAMMES[data.course];
        if (!programme || data.course === "PHD") {
            issue("course", "Select a valid programme for admission (Ph.D. admissions use the Ph.D. fee page)");
        } else {
            const entry = data.payment_subtype || "REGULAR";
            if (entry === "LATERAL" && !programme.lateralEntryYear) {
                issue("payment_subtype", `${programme.name} has no lateral entry`);
            } else if (!["REGULAR", "LATERAL"].includes(entry)) {
                issue("payment_subtype", "Select regular or lateral entry");
            }
            const expected = entry === "LATERAL" ? ROMAN[(programme.lateralEntryYear || 1) - 1] : "I";
            if (data.year && data.year !== expected) issue("year", `Admission year for this entry must be ${expected}`);
        }
    }

    if (data.payment_category === "CERTIFICATE") {
        const doc = DEGREE_DOCUMENTS[data.payment_subtype];
        if (!Object.hasOwn(CERTIFICATE_FEES, data.payment_subtype) || !doc) {
            issue("payment_subtype", "Select a valid certificate type");
        } else if (data.amount !== CERTIFICATE_FEES[data.payment_subtype]) {
            issue("amount", "Certificate fee does not match the selected certificate");
        }
        if (!PROGRAMMES[data.course]) {
            issue("course", "Select the programme you studied");
        } else if (doc && doc.programmes !== "ALL" && !doc.programmes.includes(data.course)) {
            issue("payment_subtype", `${doc.name} is not issued for ${PROGRAMMES[data.course].name}`);
        }
    }

    if (data.payment_category === "PGCP_COURSE") {
        if (!Object.hasOwn(CERT_COURSES, data.course)) issue("course", "Select a valid certificate course");
        if (!isAcademicYear(data.year)) issue("year", "Select the batch, for example 2026-27");
    }

    if (data.payment_category === "PHD_FEE" && !data.fee_type) {
        issue("fee_type", "Fee Type is required for PhD Fee");
    }
}).transform(data => {
    // Store canonical values only.
    const programme = PROGRAMMES[data.course];
    if (data.payment_category === "UNIVERSITY_EXAMINATION" && programme?.scheme === "annual") data.semester = undefined;
    if (data.payment_category === "ADMISSION" && programme) {
        const entry = data.payment_subtype === "LATERAL" ? "LATERAL" : "REGULAR";
        data.payment_subtype = entry;
        data.year = entry === "LATERAL" ? ROMAN[programme.lateralEntryYear - 1] : "I";
    }
    return data;
});

module.exports = { PaymentInitiateSchema, EXAMINATION_FEES, CERTIFICATE_FEES, CATALOG, isAcademicYear };
