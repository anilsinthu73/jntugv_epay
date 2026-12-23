import React from "react";
import { Link } from "react-router-dom";
import { PageHero } from "../components/PageHero";
import { Icon } from "../components/Icon";
import { SITE } from "../config/site";

const features = [
  ["lock", "Secure payment", "Card, UPI and bank details are entered only on the SBI ePay page, never on this site."],
  ["shield", "Confirmed with the bank", "Every payment is verified with SBI before a receipt is issued."],
  ["bank", "Right account, every time", "Each fee settles directly into its own University bank account."],
  ["receipt", "Verifiable e-receipts", "Receipts carry a reference anyone can check on this portal."],
];

export function AboutUs() {
  return (
    <div className="info-page">
      <PageHero eyebrow="JNTU-GV · About" title="About the e-Payment Portal">
        The University's official portal for paying fees online: simple for students, secure for every payment,
        and verifiable for the University.
      </PageHero>

      <figure className="info-banner">
        <img src="/images/campus.webp" width="1200" height="597" alt="JNTU-GV main building, Vizianagaram" loading="lazy" />
        <figcaption>{SITE.university}</figcaption>
      </figure>

      <section className="info-card" aria-labelledby="about-portal">
        <h2 id="about-portal">About the portal</h2>
        <p>
          The {SITE.universityShort} {SITE.portal} brings student, scholar and institutional fee payments into one
          secure online system, built with payment integration support from the <strong>State Bank of India</strong>.
        </p>
        <ul className="feature-grid">
          {features.map(([icon, title, text]) => (
            <li key={title}>
              <span className="feature-icon"><Icon name={icon} /></span>
              <strong>{title}</strong>
              <span>{text}</span>
            </li>
          ))}
        </ul>
      </section>

      <div className="info-columns">
        <section className="info-card" aria-labelledby="about-university">
          <h2 id="about-university">About {SITE.universityShort}</h2>
          <p>
            {SITE.university} ({SITE.universityShort}), established in 2021, is one of the technological universities
            of Andhra Pradesh, offering education and research in engineering, technology, pharmacy, management and sciences.
          </p>
          <ul className="tick-list">
            <li>Industry-oriented technical education</li>
            <li>Research and innovation</li>
            <li>Digital transformation and e-governance</li>
            <li>Better student services through technology</li>
          </ul>
          <a className="link-arrow" href={SITE.website} target="_blank" rel="noopener noreferrer">Visit {SITE.websiteLabel} ↗</a>
        </section>

        <section className="info-card" aria-labelledby="about-sbi">
          <h2 id="about-sbi">Payments by {SITE.gateway}</h2>
          <p>Payments are processed by {SITE.gateway}, the payment gateway of the State Bank of India, which provides:</p>
          <ul className="tick-list">
            <li>Secure transaction processing under RBI rules for digital payments</li>
            <li>UPI, RuPay debit cards, credit cards and net banking</li>
            <li>Encryption and fraud monitoring on the bank's side</li>
            <li>Settlement of each fee into the right University account</li>
          </ul>
        </section>
      </div>

      <section className="info-card info-card-accent" aria-labelledby="about-mission">
        <h2 id="about-mission">Our mission</h2>
        <p>
          To serve students, scholars and institutions with secure, transparent and modern digital services, in line
          with the University's vision of digital transformation and academic excellence.
        </p>
      </section>

      <section className="info-card credits-strip" aria-labelledby="about-credits">
        <div className="credits-people">
          <img src="/images/anil-sinthu.webp" width="400" height="400" alt="" className="avatar" loading="lazy" />
          <img src="/images/dmc-logo.webp" width="320" height="320" alt="" className="avatar avatar-logo" loading="lazy" />
        </div>
        <div>
          <h2 id="about-credits">Credits</h2>
          <p>
            Designed and developed by{" "}
            <a href={SITE.leadDeveloperUrl} target="_blank" rel="noopener noreferrer"><strong>{SITE.leadDeveloper}</strong></a>,
            Lead Developer and lead contributor. Maintained by the <strong>{SITE.maintainer}</strong>.
          </p>
          <Link className="link-arrow" to="/contributors">Meet the people behind the portal →</Link>
        </div>
      </section>
    </div>
  );
}
