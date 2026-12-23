import React from "react";
import { Link } from "react-router-dom";
import { PageHero } from "../components/PageHero";
import { SITE } from "../config/site";

// People and offices behind the portal. Names here match README.md (section 12) and the Developer Handbook.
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
  ["Dec 2026", "Live: admin panel, partner portals and automatic deployment"],
];

export function Contributors() {
  return (
    <div className="max-w-5xl mx-auto">
      <PageHero eyebrow="JNTU-GV · Contributors" title="Contributors">
        The people and offices who designed, built, approved and now maintain the {SITE.universityShort} {SITE.portal}.
      </PageHero>

      <section className="bg-white rounded-2xl shadow-sm border p-6 mb-10">
        <h3 className="text-lg font-semibold text-gray-900 mb-3">Design and development</h3>
        <p className="text-sm text-gray-700 leading-relaxed">
          <a href={SITE.leadDeveloperUrl} target="_blank" rel="noopener noreferrer" className="text-blue-700 underline">
            <strong>{SITE.leadDeveloper}</strong>
          </a>, Lead Developer and lead contributor, designed and built the portal through all six phases:
        </p>
        <ul className="list-disc ml-6 mt-3 space-y-2 text-sm text-gray-700">
          <li>the payment portal and its fee forms</li>
          <li>the {SITE.gateway} integration with category-wise settlement into University accounts</li>
          <li>the secure partner interface used by the examination and CPDFCI portals</li>
          <li>verified e-receipts, the admin panel, deployment and documentation</li>
        </ul>
      </section>

      <section className="bg-blue-50 rounded-2xl shadow-sm border border-blue-100 p-6 mb-10">
        <h3 className="text-lg font-semibold text-blue-900 mb-3">Maintaining authority</h3>
        <p className="text-sm text-gray-700 leading-relaxed">
          The portal is maintained and operated by the <strong>{SITE.maintainer}</strong>: monitoring, support,
          releases and partner onboarding. For help with a payment, write to{" "}
          <a href={`mailto:${SITE.supportEmail}`} className="text-blue-700 underline">{SITE.supportEmail}</a>.
        </p>
      </section>

      <section className="bg-white rounded-2xl shadow-sm border p-6 mb-10">
        <h3 className="text-lg font-semibold text-gray-900 mb-3">Guidance and approval</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left text-gray-700">
            <thead>
              <tr className="border-b">
                <th scope="col" className="py-2 pr-4 font-semibold">Role</th>
                <th scope="col" className="py-2 pr-4 font-semibold">Name</th>
                <th scope="col" className="py-2 font-semibold">Responsibility</th>
              </tr>
            </thead>
            <tbody>
              {team.map(([role, name, work]) => (
                <tr key={role} className="border-b last:border-0 align-top">
                  <td className="py-2 pr-4 font-medium">{role}</td>
                  <td className="py-2 pr-4">{name}</td>
                  <td className="py-2">{work}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="bg-gray-50 rounded-2xl shadow-sm border p-6 mb-10">
        <h3 className="text-lg font-semibold text-gray-900 mb-3">How the portal was built</h3>
        <ol className="list-decimal ml-6 space-y-2 text-sm text-gray-700">
          {phases.map(([when, what]) => (
            <li key={when}><strong>{when}:</strong> {what}</li>
          ))}
        </ol>
        <p className="text-sm text-gray-700 mt-3">
          Payments are processed by {SITE.gateway}, State Bank of India. <Link to="/about" className="text-blue-700 underline">About the portal</Link>.
        </p>
      </section>
    </div>
  );
}
