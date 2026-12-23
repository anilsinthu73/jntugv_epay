import React from "react";
import { Link } from "react-router-dom";
import { ESCALATION } from "../config/escalation";

/** The three places to raise a payment issue, in order (Refund & Cancellation Policy, section 11). */
export function EscalationLevels({ compact = false }) {
  return (
    <div className="escalation">
      <ol className="escalation-list">
        {ESCALATION.map(({ level, who, when, text, email }) => (
          <li key={level}>
            <span className="escalation-level">{level}</span>
            <strong>{who}</strong>
            <span className="escalation-when">{when}</span>
            {!compact && <span>{text}</span>}
            {email && <a href={`mailto:${email}`}>{email}</a>}
          </li>
        ))}
      </ol>
      <p className="escalation-note">
        The E-Pay Portal confirms payment status with the bank; it does not decide on applications, refunds or disputes.
        Start at Level 1. Full rules: <Link to="/refund-policy#dispute-resolution">Refund &amp; Cancellation Policy, section 11</Link>.
      </p>
    </div>
  );
}
