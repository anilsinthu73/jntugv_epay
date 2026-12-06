const { z } = require("zod");

const PaymentInitiateSchema = z.object({
    // Required Base Fields for Payment ID creation
    student_roll: z.string().min(1, "Student Roll Number is required"),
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
        "HOSTEL_FEE", // Assuming this exists based on logic context
        "OTHER_FEE"
    ]),
    payment_type: z.string().optional(), // Often synonymous with category or sub-category

    // Optional but recommended
    email: z.string().email().optional().or(z.literal("")),
    mobile: z.string().regex(/^[0-9]{10}$/).optional().or(z.literal("")),

    // Contextual Fields (Depends on Payment Category)
    father_name: z.string().optional(),
    study_status: z.string().optional(),
    year: z.string().optional(),
    semester: z.string().optional(),
    college_code: z.string().optional(),
    college_name: z.string().optional(),
    branch_code: z.string().optional(),
    branch_name: z.string().optional(),
    course: z.string().optional(),
    roll_number: z.string().optional(),

    // Specific Fee Details
    payment_subtype: z.string().optional(), // Used for exam_type, certificate_type, affiliation_type
    remarks: z.string().optional(),
    department: z.string().optional(),
    fee_type: z.string().optional(),
    approval_letter_ref: z.string().optional(),
    admission_ref: z.string().optional(),
    branch: z.string().optional(),
    category: z.string().optional(),
    gender: z.string().optional(),
    dob: z.string().optional(),
    aadhar: z.string().optional(),
    address: z.string().optional(),
    multiAccountInstructionDtls: z.string().optional(),
    multiAccountInstructionDetails: z.string().optional(),
    merchantId: z.string().optional(),
    aggregatorId: z.string().optional(),
    operatingMode: z.string().optional(),
    merchantCountry: z.string().optional(),
    merchantCurrency: z.string().optional(),
    merchantCustomerId: z.string().optional(),
    paymode: z.string().optional(),
    accessMedium: z.string().optional(),
    transactionSource: z.string().optional(),
    successUrl: z.string().optional(),
    failUrl: z.string().optional(),
}).superRefine((data, ctx) => {
    // Add specific checks if necessary
    if (data.payment_category === "UNIVERSITY_EXAMINATION" && !data.semester) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: "Semester is required for University Examination",
            path: ["semester"],
        });
    }
    if (data.payment_category === "PHD_FEE" && !data.fee_type) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: "Fee Type is required for PhD Fee",
            path: ["fee_type"],
        });
    }

    const multiAccountStr = data.multiAccountInstructionDtls || data.multiAccountInstructionDetails;
    if (multiAccountStr) {
        const splitString = multiAccountStr.replace(/{AMOUNT}/g, String(data.amount));
        const splits = splitString.split('||');
        let sum = 0;
        for (const split of splits) {
            const parts = split.split('|');
            if (parts.length > 0 && !isNaN(parts[0])) {
                sum += parseFloat(parts[0]);
            }
        }
        
        // Use a small epsilon for floating point comparison if necessary, but amounts should be exact
        if (Math.abs(sum - data.amount) > 0.01) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: `Sum of split amounts (${sum}) does not match the total amount (${data.amount})`,
                path: [data.multiAccountInstructionDtls ? "multiAccountInstructionDtls" : "multiAccountInstructionDetails"],
            });
        }
    }
});

module.exports = { PaymentInitiateSchema };
