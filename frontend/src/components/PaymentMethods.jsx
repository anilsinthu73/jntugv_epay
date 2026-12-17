import React from "react";
import { PAYMENT_METHODS } from "../config/paymentMethods";

/** The payment methods students can use on SBI ePay, in order of preference, with SBI's charges. */
export function PaymentMethods() {
  return (
    <details className="pay-methods">
      <summary><strong>Ways to pay:</strong> UPI (recommended), RuPay debit card, credit card, net banking</summary>
      <ol>
        {PAYMENT_METHODS.map(m => (
          <li key={m.key}>
            <strong>{m.name}</strong>{m.priority === 1 ? " (recommended)" : ""}: {m.detail}.
            <span className="pay-methods-charge"> {m.charge}.</span>
          </li>
        ))}
      </ol>
      <p>You choose the method on the SBI ePay page. Charges are SBI's; the amount above is the University fee.</p>
    </details>
  );
}
