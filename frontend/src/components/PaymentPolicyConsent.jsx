import React from "react";
import { policiesVisible, policyLinks } from "../policies/policyConfig";

export function PaymentPolicyConsent() {
  if (!policiesVisible) return null;

  return (
    <div className="my-4 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm">
      <label className="flex items-start gap-2">
        <input className="mt-1" type="checkbox" name="policyConsent" required />
        <span>I have read and agree to the Privacy Policy, Terms &amp; Conditions, and Refund &amp; Cancellation Policy of JNTU-GV.</span>
      </label>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 pl-5">
        {policyLinks.map(({ href, label }) => (
          <li key={href}><a className="text-blue-800 underline" href={href} target="_blank" rel="noopener noreferrer">{label} (opens in a new tab)</a></li>
        ))}
      </ul>
    </div>
  );
}
