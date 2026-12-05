import React from "react";
import { Link } from "react-router-dom";
import { policiesVisible, policyLinks } from "../policies/policyConfig";
import styles from "../styles/components/Footer.module.css";

export function Footer() {
  const policies = policiesVisible ? policyLinks : [
    { href: "/privacy", label: "Privacy Policy" },
    { href: "/terms", label: "Terms & Conditions" }
  ];
  return (
    <footer className={styles.root}>
      <div className={styles.grid}>
        <div>
          <h2>JNTU-GV e-Payment Portal</h2>
          <p>Jawaharlal Nehru Technological University Gurajada, Vizianagaram</p>
          <p>© {new Date().getFullYear()} JNTU-GV</p>
        </div>
        <nav aria-label="University services">
          <h3>Portal</h3>
          <Link to="/">Home</Link>
          <Link to="/about">About the portal</Link>
          <Link to="/history">Transaction history</Link>
        </nav>
        <nav aria-label="Payment policies">
          <h3>Policies</h3>
          {policies.map(({ href, label }) => (
            <Link key={href} to={href}>{label}</Link>
          ))}
        </nav>
        <nav aria-label="Payment assistance">
          <h3>Help with a payment</h3>
          <Link to="/contact">Contact support</Link>
          <Link to="/faq">Frequently asked questions</Link>
          <a href="mailto:support@jntugv.edu.in">support@jntugv.edu.in</a>
        </nav>
      </div>
    </footer>
  );
}
