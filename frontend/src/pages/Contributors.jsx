import React from "react";
import { Link } from "react-router-dom";
import { PageHero } from "../components/PageHero";
import { Icon } from "../components/Icon";
import { SITE } from "../config/site";

// People and offices behind the portal. Names here match README.md (section 12) and the Developer Handbook.
const built = [
  "The payment portal and its fee forms",
  `The ${SITE.gateway} integration, with each fee settled into its own University account`,
  "The secure partner interface used by the examination and CPDFCI portals",
  "Verified e-receipts, the admin panel, deployment and documentation",
];

const team = [
  ["Vice-Chancellor", "JNTU-GV", "Final approval of the portal and its payment policies"],
  ["Registrar", "JNTU-GV", "Administrative approval: bank arrangements, fee notifications and policies"],
  ["Departmental Head", "Dr. B. Nalini", "Department ownership, priorities and approvals"],
  ["Examinations Head", "Dr. Ch. Bindu Madhuri", "Examination payments: degree certificates and special supplementary"],
  ["Technical Head", "Mr. Anil Wurity", "Technical direction, security, infrastructure and production sign-off"],
];

const phases = [
  ["Oct 2025 – Jan 2026", "Single-account payment portal"],
  ["Jan 2026 – May 2026", "Multi-account settlement design with SBI"],
  ["May 2026 – Aug 2026", "Encryption and return handling tests"],
  ["Aug 2026 – Sep 2026", "End-to-end multi-account testing"],
  ["Sep 2026 – Nov 2026", "Live kit and production setup"],
  ["6 – 15 Dec 2026", "Live with SBI: mobile-first portal, e-receipts, admin panel and partner portals"],
  ["16 – 17 Dec 2026", "Settlement tracking and the production database"],
  ["22 – 23 Dec 2026", "Special Supplementary examination payments live (University notification of 22 Dec 2026)"],
  ["23 – 24 Dec 2026", "Examination certificate services integrated with the examination portal"],
];

export function Contributors() {
  return (
    <div className="info-page">
      <PageHero eyebrow="JNTU-GV · Contributors" title="Contributors">
        The people and offices who designed, built, approved and now maintain the {SITE.universityShort} {SITE.portal}.
      </PageHero>

      <div className="info-columns">
        <section className="info-card person-card" aria-labelledby="lead-dev">
          <img src="/images/anil-sinthu.webp" width="400" height="400" alt={`${SITE.leadDeveloper}`} className="person-photo" />
          <div>
            <p className="eyebrow-dark">Design and development</p>
            <h2 id="lead-dev">{SITE.leadDeveloper}</h2>
            <p className="person-role">Lead Developer and lead contributor</p>
            <p>Designed and built the portal through all nine phases:</p>
            <ul className="tick-list">
              {built.map((item) => <li key={item}>{item}</li>)}
            </ul>
            <a className="btn btn-outline" href={SITE.leadDeveloperUrl} target="_blank" rel="noopener noreferrer">
              View portfolio ↗
            </a>
          </div>
        </section>

        <section className="info-card person-card" aria-labelledby="maintainer">
          <img src="/images/dmc-logo.webp" width="320" height="320" alt="Digital Monitoring Cell logo" className="person-photo person-logo" />
          <div>
            <p className="eyebrow-dark">Maintaining authority</p>
            <h2 id="maintainer">{SITE.maintainer}</h2>
            <p>
              Maintains and operates the portal: monitoring, support, releases and onboarding of partner portals.
            </p>
            <p className="person-contact">
              <Icon name="mail" />
              <span>Help with a payment: <a href={`mailto:${SITE.supportEmail}`}>{SITE.supportEmail}</a></span>
            </p>
          </div>
        </section>
      </div>

      <section className="info-card" aria-labelledby="guidance">
        <h2 id="guidance">Guidance and approval</h2>
        <ul className="role-grid">
          {team.map(([role, name, work]) => (
            <li key={role}>
              <span className="role-title">{role}</span>
              <strong>{name}</strong>
              <span>{work}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="info-card" aria-labelledby="timeline">
        <h2 id="timeline">How the portal was built</h2>
        <ol className="timeline">
          {phases.map(([when, what], i) => (
            <li key={when} className={i === phases.length - 1 ? "current" : undefined}>
              <span className="timeline-when">{when}</span>
              <span>{what}</span>
            </li>
          ))}
        </ol>
        <p className="info-foot">
          Payments are processed by {SITE.gateway}, State Bank of India. <Link to="/about">About the portal →</Link>
        </p>
      </section>
    </div>
  );
}
