import { SITE } from "./site";

// Where payers raise a payment issue, in order. Matches section 11 of the Refund & Cancellation Policy
// (src/policies/refund.md); change both together.
export const ESCALATION = [
  {
    level: "Level 1",
    who: "Partner portal or University section",
    when: "Applications, fees and refunds",
    text: `The portal or section you applied and paid through, for example ${SITE.examsPortalLabel} for degree certificates and special supplementary examinations, or the concerned University section for fees paid directly on this portal. It decides on the application, the fee and any refund.`,
  },
  {
    level: "Level 2",
    who: "E-Pay Support",
    when: "The payment itself, or unresolved at Level 1",
    text: `Money debited but not shown as paid, a pending status or a duplicate payment. Write to ${SITE.supportEmail}; we check the transaction with SBI and confirm its status to you and to Level 1.`,
    email: SITE.supportEmail,
  },
  {
    level: "Level 3",
    who: "The Registrar, JNTU-GV",
    when: "Still unresolved after Levels 1 and 2",
    text: "The competent University authority, whose decision is final. Include the replies or references you received at Levels 1 and 2.",
  },
];
