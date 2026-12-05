import React, { useState } from "react";
import { Link } from "react-router-dom";

const groups = [
  ["Academic fees", [
    ["/exam-fee", "Examinations", "Regular and supplementary examination fees"],
    ["/admissions", "Admissions", "Admission and registration fees"],
    ["/phd-fee", "Research & development", "Ph.D. registration, tuition and semester fees"],
    ["/certificates", "Degree documents", "OD, PC, CMM, migration certificates and transcripts"],
    ["/pgcp", "Certification courses (PGCP)", "Fees specified in your certification course notice"]
  ]],
  ["B.Pharmacy", [
    ["/bpharm-admissions", "B.Pharmacy admissions", "Admission fees for incoming pharmacy students"],
    ["/bpharm-examinations", "B.Pharmacy examinations", "Regular and supplementary pharmacy examinations"]
  ]],
  ["Other university services", [
    ["/affiliation", "College affiliation", "Affiliation and inspection fees"],
    ["/hostels", "Hostel fees", "Room and accommodation payments"],
    ["/challan", "Direct challan", "Fines and miscellaneous university charges"]
  ]]
];

export function Home() {
  const [query, setQuery] = useState("");
  const terms = query.toLowerCase().trim().split(/\s+/);
  const matches = groups.map(([group, items]) => [group, items.filter(([, title, desc]) =>
    terms.every(term => `${group} ${title} ${desc}`.toLowerCase().includes(term))
  )]).filter(([, items]) => items.length);

  return (
    <div className="service-directory">
      <header className="academic-intro">
        <h1>University fee payments</h1>
        <p>Select the service named on your University fee notice.</p>
        <Link to="/history">View transaction history <span aria-hidden="true">→</span></Link>
      </header>
      <div className="directory-search">
        <label htmlFor="fee-search">Find a payment service</label>
        <input id="fee-search" type="search" placeholder="Search by fee, course or document" value={query} onChange={event => setQuery(event.target.value)} />
      </div>
      {matches.map(([group, items]) => (
        <section key={group} className="directory-section">
          <h2>{group}</h2>
          <ul>{items.map(([path, title, desc]) => (
            <li key={path}><Link to={path}><strong>{title}</strong><span>{desc}</span><b aria-hidden="true">→</b></Link></li>
          ))}</ul>
        </section>
      ))}
      {!matches.length && <p role="status">No matching service. <button className="underline" onClick={() => setQuery("")}>Show all services</button></p>}
    </div>
  );
}
