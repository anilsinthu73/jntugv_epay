import React from "react";
import { Link } from "react-router-dom";
import { policiesVisible, policyLinks } from "../policies/policyConfig";

export function PausedHome() {
  const links = [
    { href: "/about", label: "About the portal" },
    { href: "/contact", label: "Contact support" },
    { href: "/faq", label: "Frequently asked questions" },
    { href: "/history", label: "Transaction history" },
    ...(policiesVisible ? policyLinks : [
      { href: "/terms", label: "Terms & Conditions" },
      { href: "/privacy", label: "Privacy Policy" }
    ])
  ];

  return (
    <section className="mx-auto max-w-3xl py-8 text-center sm:py-14">
      <h1 className="text-3xl font-bold text-slate-900 sm:text-4xl">University fee payments are paused</h1>
      <p className="mx-auto mt-4 max-w-xl text-slate-700">Please check back before starting a new payment. For an earlier transaction, check your payment history or contact University support with your reference number.</p>
      <nav aria-label="Available portal pages" className="mt-8">
        <ul className="grid gap-3 sm:grid-cols-2">
          {links.map(({ href, label }) => (
            <li key={href}><Link className="block rounded-lg border border-blue-200 px-4 py-3 font-semibold text-blue-900 hover:bg-blue-50" to={href}>{label}</Link></li>
          ))}
        </ul>
      </nav>
    </section>
  );
}
