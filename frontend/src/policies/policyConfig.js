export const policiesVisible = import.meta.env.DEV ||
  import.meta.env.VITE_EPAY_POLICIES_APPROVED === "true";

export const policyLinks = [
  { href: "/privacy-policy", label: "Privacy Policy", description: "How personal and transaction information is collected and protected." },
  { href: "/terms-and-conditions", label: "Terms & Conditions", description: "Conditions for using the University payment portal." },
  { href: "/refund-policy", label: "Refund & Cancellation Policy", description: "Refund eligibility, failed transactions, and cancellation conditions." }
];
