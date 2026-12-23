import React from "react";
import { Link } from "react-router-dom";
import { policiesVisible, policyLinks } from "../policies/policyConfig";
import { SITE } from "../config/site";
import { Icon } from "./Icon";

export function Footer() {
  const policies = policiesVisible ? policyLinks : [
    { href: "/privacy", label: "Privacy Policy" },
    { href: "/terms", label: "Terms & Conditions" }
  ];
  return (
    <footer className="site-footer">
      <div className="container footer-grid">
        <div>
          <div className="footer-brand">
            <img src="/jntugv-logo.png" alt="" width="48" height="48" />
            <div>
              <h2>{SITE.universityShort} {SITE.portal}</h2>
              <p>{SITE.university}</p>
            </div>
          </div>
          <p>Online payment of University fees. Pay by UPI, RuPay debit card, credit card or net banking. Your payment details are entered only on the {SITE.gateway} payment page, never on this site.</p>
        </div>
        <nav aria-label="Portal">
          <h3>Portal</h3>
          <Link to="/">All payment services</Link>
          <Link to="/history">Transaction history</Link>
          <Link to="/about">About the portal</Link>
          <Link to="/contributors">Contributors</Link>
          <a href={SITE.website} target="_blank" rel="noopener noreferrer">University website ↗</a>
        </nav>
        <nav aria-label="Payment policies">
          <h3>Policies</h3>
          {policies.map(({ href, label }) => <Link key={href} to={href}>{label}</Link>)}
        </nav>
        <nav aria-label="Help with a payment">
          <h3>Help</h3>
          <Link to="/faq">Frequently asked questions</Link>
          <Link to="/contact">Contact support</Link>
          <a href={`mailto:${SITE.supportEmail}`}>{SITE.supportEmail}</a>
        </nav>
      </div>
      <div className="footer-bar">
        <div className="container">
          <span>
            © {new Date().getFullYear()} {SITE.universityShort}. All rights reserved. Designed and developed by{" "}
            <a href={SITE.leadDeveloperUrl} target="_blank" rel="noopener noreferrer"><strong>{SITE.leadDeveloper}</strong></a>.
            Maintained by the <strong>{SITE.maintainer}</strong>. <Link to="/contributors">Contributors</Link>
          </span>
          <span className="sbi-mark"><Icon name="lock" />Payments processed by {SITE.gateway}</span>
        </div>
      </div>
    </footer>
  );
}
