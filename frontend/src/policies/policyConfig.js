export const policiesVisible = import.meta.env.DEV ||
  import.meta.env.VITE_EPAY_POLICIES_APPROVED === "true";

// key: which policy a page shows; short: the label on the policy switcher;
// summary: the "In plain language" box at the top of the policy.
export const policyLinks = [
  {
    key: "privacy", href: "/privacy-policy", label: "Privacy Policy", short: "Privacy",
    description: "How personal and transaction information is collected and protected.",
    summary: "The University uses your details to process fees, issue receipts, reconcile transactions and resolve payment issues. Enter card details, PINs, passwords and OTPs only on your authorised payment provider’s secure page.",
  },
  {
    key: "terms", href: "/terms-and-conditions", label: "Terms & Conditions", short: "Terms",
    description: "Conditions for using the University payment portal.",
    summary: "Use this portal only for genuine University payments, enter correct details, and pay only through the SBI gateway. Fees once paid are generally non-refundable; see the Refund & Cancellation Policy for the exceptions.",
  },
  {
    key: "refund", href: "/refund-policy", label: "Refund & Cancellation Policy", short: "Refunds",
    description: "Refund eligibility, failed transactions, and cancellation conditions.",
    summary: "If your account was debited and the portal shows a failed or pending payment, keep your transaction reference and verify the status before paying again. Refund eligibility depends on University rules and approval. Raise issues first with the portal or section you applied through, then E-Pay Support, then the Registrar (Section 11).",
  },
];
