import React, { useState } from "react";
import { Link } from "react-router-dom";
import { Icon } from "../components/Icon";
import { SITE } from "../config/site";
import { CERTIFICATE_COURSES } from "../config/catalog";
import { useServices } from "../api/services";

// [path, title, description, icon, fee category (null = always shown)]
const groups = [
  ["Examinations & academic records", "Exam branch", [
    // Applied for on the examination portal, which sends the student here to pay.
    ["/certificates", "Degree certificates & documents", `OD, PC, CMM, migration and transcripts: apply on ${SITE.examsPortalLabel}`, "certificate", null],
  ]],
  ["Admissions & programmes", "Academic sections", [
    ["/admissions", "Engineering & management admissions", "B.Tech (incl. lateral entry), M.Tech, MCA and MBA", "cap", "ADMISSION"],
    ["/phd-fee", "Ph.D. & research", "Registration, tuition and semester fees for research scholars", "research", "PHD_FEE"],
  ]],
  ["Certificate programmes", "Certificate courses",
    CERTIFICATE_COURSES.map(c => [`/certificate-courses/${c.slug}`, c.name, "Certificate programme fee, batch-wise", "course", "PGCP_COURSE"])],
  ["Pharmacy", "Pharmacy", [
    ["/bpharm-admissions", "Pharmacy admissions", "B.Pharm (incl. lateral entry), M.Pharm, Pharm.D and Pharm.D (PB)", "pharmacy", "ADMISSION"],
  ]],
  ["Colleges & campus services", "Administration", [
    ["/affiliation", "College affiliation", "Affiliation and inspection fees for affiliated colleges", "building", "AFFILIATION"],
    ["/hostels", "Hostel fees", "Room and accommodation payments", "bed", "HOSTEL_FEE"],
    ["/challan", "Direct challan", "Fines and miscellaneous University charges", "receipt", "OTHER_FEE"],
  ]],
];

export function Home() {
  const [query, setQuery] = useState("");
  const { open, loading } = useServices();
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const available = groups.map(([group, unit, items]) => [group, unit, items.filter(([, , , , category]) => !category || open.includes(category))]);
  const closedCount = groups.reduce((n, [, , items]) => n + items.filter(([, , , , category]) => category && !open.includes(category)).length, 0);
  const matches = available
    .map(([group, unit, items]) => [group, unit, items.filter(([, title, desc]) =>
      terms.every(term => `${group} ${title} ${desc}`.toLowerCase().includes(term)))])
    .filter(([, , items]) => items.length);
  const count = matches.reduce((n, [, , items]) => n + items.length, 0);

  return (
    <>
      <section className="home-hero">
        <div className="home-hero-grid">
          <div>
            <p className="eyebrow">{SITE.university}</p>
            <h1>University fee payments, online and secure</h1>
            <p className="lead">
              Pay University fees securely through {SITE.gateway}. Degree certificates are applied for on
              {" "}{SITE.examsPortalLabel}, which brings you here to pay and takes you back afterwards.
            </p>
            <div className="home-hero-actions">
              <a className="btn btn-gold" href="#services"><Icon name="arrowRight" />Choose a payment service</a>
              <Link className="btn btn-outline" to="/history"><Icon name="history" />Transaction history</Link>
            </div>
          </div>
          <aside className="hero-panel" aria-label="How to pay">
            <h2>How to pay</h2>
            <ol>
              <li><span><strong>Select the service</strong>As listed in your section's fee notice.</span></li>
              <li><span><strong>Enter and review details</strong>The fee is calculated by the University.</span></li>
              <li><span><strong>Pay on {SITE.gateway}</strong>UPI, RuPay debit card, credit card or net banking, then get your receipt.</span></li>
            </ol>
          </aside>
        </div>
      </section>

      <div id="services" className="search-bar">
        <div>
          <label htmlFor="fee-search">Find a payment service</label>
          <div className="search-field">
            <Icon name="search" />
            <input id="fee-search" type="search" placeholder="Search by fee, course or document, e.g. “CMM”"
              value={query} onChange={event => setQuery(event.target.value)} aria-describedby="fee-search-results" />
            {query && <button type="button" onClick={() => setQuery("")}>Clear</button>}
          </div>
        </div>
        <p id="fee-search-results" className="results-count" role="status" aria-live="polite">
          {count} {count === 1 ? "service" : "services"} {query ? "match your search" : "available"}
        </p>
      </div>

      {matches.map(([group, unit, items]) => (
        <section key={group} className="service-group" aria-labelledby={`g-${unit.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}>
          <div className="service-group-head">
            <h2 id={`g-${unit.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}>{group}</h2>
            <span>{unit}</span>
          </div>
          <ul className="service-grid">
            {items.map(([path, title, desc, icon, category]) => (
              <li key={path}>
                <Link className="service-card" to={path}>
                  <span className="service-icon"><Icon name={icon} /></span>
                  <strong>{title}</strong>
                  <p>{desc}</p>
                  <span className="go">{category ? "Pay now →" : "How to apply and pay →"}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}

      {!loading && closedCount > 0 && !query && (
        <div className="notice notice-info" role="status">
          <Icon name="clock" />
          <span>
            Admission, Ph.D., certificate course, affiliation, hostel and challan payments will open here soon, after
            testing. Watch the official notification on {SITE.websiteLabel}.
          </span>
        </div>
      )}

      {!matches.length && (
        <div className="empty-state" role="status">
          <p><strong>No service matches “{query}”.</strong></p>
          <p>Try another word, or <button type="button" className="chip" onClick={() => setQuery("")}>show all services</button></p>
        </div>
      )}
    </>
  );
}
