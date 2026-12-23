import { PageHero } from "../components/PageHero";
import React from "react";
import { EscalationLevels } from "../components/EscalationLevels";

export function FAQ() {
  const faqs = [
    {
      q: "What is the JNTU-GV Unified Payments Portal?",
      a: "It is the official online platform for paying admission, Ph.D., certificate course, affiliation, hostel and other University fees, and direct challans, through SBI ePay."
    },
    {
      q: "How do I pay examination or degree certificate fees?",
      a: "Examination fees are handled by the Examination branch, and degree certificates (OD, PC, CMM, migration, transcripts) are applied for on exams.jntugv.edu.in. For certificates, that portal sends you to this portal to pay with SBI ePay and brings you back automatically afterwards."
    },
    {
      q: "Which payment methods are supported?",
      a: "UPI (recommended: no charge from a bank account; 1.25% + GST for a RuPay credit card or credit line on UPI), RuPay debit cards (no charge), all credit cards (1.25% + GST), net banking (₹15 for SBI, ₹20 for other banks, + GST) and NEFT/RTGS. You choose the method on the SBI ePay page; any SBI charge is added to the fee and shown on your receipt."
    },
    {
      q: "Where should I enter my banking details?",
      a: "Enter banking credentials only on the authorised payment provider’s page. University support does not need your PIN, password or OTP to check a transaction."
    },
    {
      q: "I paid the fee, but the receipt didn't generate. What should I do?",
      a: "Check your transaction history and bank statement before paying again. If money was debited but the payment is not shown as paid, write to E-Pay Support (support.epay@jntugv.edu.in) with the transaction reference; we check it with SBI and confirm the status to you and to the portal or section you applied through."
    },
    {
      q: "Can I get a refund?",
      a: "Ask the portal or University section you applied and paid through (Level 1): it decides on refunds. E-Pay Support confirms the payment with the bank, and the Registrar is the final authority. See the Refund & Cancellation Policy for the procedure."
    },
    {
      q: "Why is my hallticket number showing as invalid?",
      a: "Ensure the HT number is in the correct JNTU-GV format (e.g., 22XX1A1234). Avoid spaces or special characters."
    },
    {
      q: "Whom should I contact for technical issues?",
      a: "For problems with this payment portal or a payment, email support.epay@jntugv.edu.in or use the Contact Us page. For problems with an application, contact the portal or University section you applied through."
    },
    {
      q: "Where do I raise a payment issue, and how is it escalated?",
      a: <EscalationLevels compact />
    },
    {
      q: "Is student data stored on the portal?",
      a: "No sensitive payment data is stored on University servers. Only minimal metadata is used for receipts and record verification."
    }
  ];

  return (
    <div className="max-w-4xl mx-auto">
      <PageHero eyebrow="JNTU-GV · Help" title="Frequently asked questions">
        Answers to common questions about fee payments, receipts and the portal.
      </PageHero>

      {/* FAQ LIST */}
      <div className="space-y-4">
        {faqs.map((item, index) => (
          <details
            key={index}
            className="bg-white border border-gray-200 rounded-xl p-4 shadow-sm cursor-pointer"
          >
            <summary className="text-gray-900 font-medium text-sm">
              {item.q}
            </summary>
            <div className="mt-2 text-sm text-gray-700 leading-relaxed">
              {item.a}
            </div>
          </details>
        ))}
      </div>
    </div>
  );
}
