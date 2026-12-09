const { z } = require("zod");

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
    if (data.payment_category === "UNIVERSITY_EXAMINATION" && !data.semester) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: "Semester is required for University Examination",
            path: ["semester"],
        });
    }
    if (data.payment_category === "UNIVERSITY_EXAMINATION") {
        if (!Object.hasOwn(EXAMINATION_FEES, data.payment_subtype)) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: "Select a valid examination fee type",
                path: ["payment_subtype"],
            });
        } else if (data.amount !== EXAMINATION_FEES[data.payment_subtype]) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: "Examination fee does not match the selected fee type",
                path: ["amount"],
            });
        }
    }
    if (data.payment_category === "CERTIFICATE") {
        if (!Object.hasOwn(CERTIFICATE_FEES, data.payment_subtype)) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: "Select a valid certificate type",
                path: ["payment_subtype"],
            });
        } else if (data.amount !== CERTIFICATE_FEES[data.payment_subtype]) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: "Certificate fee does not match the selected certificate",
                path: ["amount"],
            });
        }
    }
    if (data.payment_category === "PHD_FEE" && !data.fee_type) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: "Fee Type is required for PhD Fee",
            path: ["fee_type"],
        });
    }
});

module.exports = { PaymentInitiateSchema, EXAMINATION_FEES, CERTIFICATE_FEES };
