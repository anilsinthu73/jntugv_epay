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

// Certificate fee schedule, for this portal's own forms. Partner portals (exams.jntugv.edu.in and others) own
// and validate their own amounts: a partner's signed amount is accepted as sent and frozen on the order
// (PartnerInitiateSchema below; see docs/partner-integration.md). Confirm amounts with the Examination branch / Finance.
const CERTIFICATE_FEES = Object.freeze({
    OD_Post_Conv: 1500,
    OD_Pre_Conv: 3500,
    PC: 250,
    CMM: 250,
    MIGRATION: 600,
    TRANSCRIPTS: 1000,
});

// Programme fees collected for a partner portal (category PROGRAMME), by programme code and fee.
// CPDFCI: application number like CPDFCI-2027-0001; partner_ref is that number + "-REG" or "-CF".
const PROGRAMME_FEES = Object.freeze({
    CPDFCI: Object.freeze({
        name: "Certificate Programme in Digital Forensics & Cyber Investigation (CPDFCI)",
        applicationPattern: /^CPDFCI-20\d{2}-\d{4}$/,
        fees: Object.freeze({
            REGISTRATION: Object.freeze({ amount: 500, name: "Registration fee", refSuffix: "-REG" }),
            COURSE_FEE: Object.freeze({ amount: 12000, name: "Course fee", refSuffix: "-CF" }),
        }),
    }),
});

// Special supplementary examinations: a flat fee per subject (or per project), started only by the
// Special Supplementary Examinations portal, which sets the amount itself (reference: SPECIAL_SUPPLY_FEE x subject_count).
const SPECIAL_SUPPLY_FEE = 7500;
const SPECIAL_SUPPLY_MAX_SUBJECTS = 20;
const SPECIAL_SUPPLY_TYPES = Object.freeze({ SUBJECT: "Subject", PROJECT: "Project" });
const REGULATIONS = Object.freeze(["R09", "R13", "R16", "R19", "R20", "R23", "PCI"]);

// Optional text field capped at its database column size (see src/models).
const text = (max) => z.string().trim().max(max).optional();

const InitiateFields = z.object({
    // Required Base Fields for Payment ID creation
    student_roll: z.string().trim().min(1, "Student Roll Number is required").max(50),
    student_name: z.string().trim().min(1).max(100).regex(/^[^|\r\n]+$/, "Invalid character in name"),
    amount: z.union([z.string(), z.number()]).transform(String)
      .pipe(z.string().regex(/^\d{1,8}(?:\.\d{1,2})?$/, "Enter a valid INR amount"))
      .transform(Number).pipe(z.number().positive()),
    payment_category: z.enum([
        // Examination fees are not collected through this portal.
        "PHD_FEE",
        "CERTIFICATE",
        "PGCP_COURSE",
        "ADMISSION",
        "AFFILIATION",
        "HOSTEL_FEE",
        "OTHER_FEE",
        "PROGRAMME", // partner portals only (e.g. CPDFCI)
        "SPECIAL_SUPPLEMENTARY" // Special Supplementary Examinations portal only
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
    payment_subtype: text(100), // certificate_type, affiliation_type, admission entry
    remarks: text(255),
    // Special supplementary: number of subjects (or projects) paid for, and the regulation.
    subject_count: z.number().int().min(1).max(SPECIAL_SUPPLY_MAX_SUBJECTS).optional(),
    regulation: z.enum(REGULATIONS).optional(),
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
});

// partnerAmount: the amount comes from a partner portal's signed request. The partner owns and validates its
// fees, so the amount is not checked against the fee tables here; every other rule still applies.
const initiateSchema = ({ partnerAmount }) => InitiateFields.superRefine((data, ctx) => {
    const issue = (path, message) => ctx.addIssue({ code: z.ZodIssueCode.custom, message, path: [path] });

    for (const field of ["college_code", "college_name", "branch_code", "branch_name", "course", "branch", "year", "semester"]) {
        if (data[field] && PLACEHOLDER.test(data[field])) issue(field, `Enter a real ${field.replace("_", " ")} or leave it out`);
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
        // A partner may send any certificate type in the catalog (degreeDocuments, 23 since 29 Dec 2026); this
        // portal's own forms only the six with a fee in CERTIFICATE_FEES (the others are marked partnerOnly).
        const doc = Object.hasOwn(DEGREE_DOCUMENTS, data.payment_subtype || "") ? DEGREE_DOCUMENTS[data.payment_subtype] : null;
        const ownForm = !partnerAmount;
        if (!doc || (ownForm && (doc.partnerOnly || !Object.hasOwn(CERTIFICATE_FEES, data.payment_subtype)))) {
            issue("payment_subtype", "Select a valid certificate type");
        } else if (!partnerAmount && data.amount !== CERTIFICATE_FEES[data.payment_subtype]) {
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

    if (data.payment_category === "PROGRAMME") {
        const programme = Object.hasOwn(PROGRAMME_FEES, data.course) ? PROGRAMME_FEES[data.course] : null;
        if (!programme) {
            issue("course", "Unknown programme");
        } else {
            const fee = Object.hasOwn(programme.fees, data.payment_subtype) ? programme.fees[data.payment_subtype] : null;
            if (!fee) issue("payment_subtype", `Fee must be one of ${Object.keys(programme.fees).join(", ")}`);
            else if (!partnerAmount && data.amount !== fee.amount) issue("amount", `${fee.name} for ${data.course} is ${fee.amount}`);
            if (!programme.applicationPattern.test(data.student_roll)) {
                issue("student_roll", `Application number must look like ${data.course}-2027-0001`);
            }
        }
    }

    if (data.payment_category === "SPECIAL_SUPPLEMENTARY") {
        if (!PROGRAMMES[data.course] || data.course === "PHD") issue("course", "Select the programme studied");
        if (!Object.hasOwn(SPECIAL_SUPPLY_TYPES, data.payment_subtype)) issue("payment_subtype", "Must be SUBJECT or PROJECT");
        if (!data.regulation) issue("regulation", `Regulation is required (${REGULATIONS.join(", ")})`);
        if (!data.subject_count) {
            issue("subject_count", `Number of subjects is required (1-${SPECIAL_SUPPLY_MAX_SUBJECTS})`);
        } else if (!partnerAmount && data.amount !== SPECIAL_SUPPLY_FEE * data.subject_count) {
            issue("amount", `Fee must be ${SPECIAL_SUPPLY_FEE} x ${data.subject_count} = ${SPECIAL_SUPPLY_FEE * data.subject_count}`);
        }
    }

    if (data.payment_category === "PHD_FEE" && !data.fee_type) {
        issue("fee_type", "Fee Type is required for PhD Fee");
    }
}).transform(data => {
    // Store canonical values only.
    const programme = PROGRAMMES[data.course];
    if (data.payment_category === "ADMISSION" && programme) {
        const entry = data.payment_subtype === "LATERAL" ? "LATERAL" : "REGULAR";
        data.payment_subtype = entry;
        data.year = entry === "LATERAL" ? ROMAN[programme.lateralEntryYear - 1] : "I";
    }
    if (data.payment_category === "PROGRAMME") {
        // The fee (REGISTRATION / COURSE_FEE) is stored as the payment type.
        data.payment_type = data.payment_subtype;
    }
    if (data.payment_category === "SPECIAL_SUPPLEMENTARY") {
        const kind = SPECIAL_SUPPLY_TYPES[data.payment_subtype].toLowerCase();
        data.payment_type = data.payment_subtype;
        // What was paid for, kept on the order and shown on the receipt.
        const count = `${data.subject_count} ${kind}${data.subject_count > 1 ? "s" : ""}`;
        data.remarks = [partnerAmount ? count : `${count} x Rs.${SPECIAL_SUPPLY_FEE}`,
            data.regulation, data.remarks].filter(Boolean).join("; ").slice(0, 255);
    }
    return data;
});

// This portal's own forms: the amount must match the fee tables.
const PaymentInitiateSchema = initiateSchema({ partnerAmount: false });
// Partner portals: the partner's signed amount is taken as is (any positive INR amount, at most 2 decimals).
const PartnerInitiateSchema = initiateSchema({ partnerAmount: true });

// Extra fields a partner portal sends with a signed request (see utils/partnerAuth.js).
const PartnerFieldsSchema = z.object({
    // The partner's own application / order number, echoed back in the signed result.
    partner_ref: z.string().trim().regex(/^[A-Za-z0-9._\/-]{1,64}$/, "partner_ref: 1-64 letters, digits or . _ / -"),
    // Where to send the student after payment; must be HTTPS on the partner's registered origin.
    return_url: z.string().trim().url().max(255),
});

module.exports = {
    PaymentInitiateSchema, PartnerInitiateSchema, PartnerFieldsSchema, CERTIFICATE_FEES, PROGRAMME_FEES,
    SPECIAL_SUPPLY_FEE, SPECIAL_SUPPLY_MAX_SUBJECTS, REGULATIONS, CATALOG, isAcademicYear,
};
