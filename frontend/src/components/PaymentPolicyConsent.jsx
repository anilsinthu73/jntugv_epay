import React from "react";
import { policiesVisible, policyLinks } from "../policies/policyConfig";

export function PaymentPolicyConsent() {
  if (!policiesVisible) return null;

  return (
    <div className="consent">
      <label>
        <input type="checkbox" name="policyConsent" required />
        <span>I have read and agree to the Privacy Policy, Terms &amp; Conditions, and Refund &amp; Cancellation Policy of JNTU-GV, and I confirm that the details entered are correct.</span>
      </label>
      <ul>
        {policyLinks.map(({ href, label }) => (
          <li key={href}><a href={href} target="_blank" rel="noopener noreferrer">{label} (opens in a new tab)</a></li>
        ))}
      </ul>
    </div>
  );
}
