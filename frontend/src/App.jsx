
import React from "react";
import "./index.css";
import { Routes, Route, Navigate, Link, useLocation } from "react-router-dom";

import { PortalLayout } from "./layouts/PortalLayout";

// Pages
import { VerifiedReceipt } from "./pages/VerifiedReceipt";
import { PausedHome } from "./pages/PausedHome";
import { Home } from "./pages/Home";
import { ExamFeeForm } from "./pages/forms/ExamFeeForm";
import { CertificatesForm } from "./pages/forms/CertificatesForm";
import { PgcpForm } from "./pages/forms/PgcpForm";
import { AdmissionsForm } from "./pages/forms/AdmissionsForm";
import { AffiliationForm } from "./pages/forms/AffiliationForm";
import { ChallanForm } from "./pages/forms/ChallanForm";
import { PhDFeeForm } from "./pages/forms/PhDFeeForm";
import { ErrorPage } from "./pages/ErrorPage";
import { PageDisabled } from "./pages/PageDisabled";
import { NotFound } from "./pages/NotFound";
import { ContactUs } from "./pages/ContactUs";
import { AboutUs } from "./pages/AboutUs";
import { FAQ } from "./pages/FAQ";
import { TermsAndConditions } from "./pages/TermsAndConditions";
import { PrivacyPolicy } from "./pages/PrivacyPolicy";
import { PolicyDocument } from "./pages/PolicyDocument";
import { policiesVisible } from "./policies/policyConfig";
import privacyDraft from "./policies/privacy.md?raw";
import refundDraft from "./policies/refund.md?raw";
import { TransactionHistory } from "./pages/TransactionHistory";

// System / Status pages
import { ServerError } from "./pages/ServerError";
import { Maintenance500 } from "./pages/system/Maintenance500";
import { ServerDown } from "./pages/system/ServerDown";

const feeRoutes = [
  ["exam-fee", ExamFeeForm],
  ["certificates", CertificatesForm],
  ["pgcp", PgcpForm],
  ["admissions", AdmissionsForm],
  ["affiliation", AffiliationForm],
  ["challan", ChallanForm],
  ["phd-fee", PhDFeeForm],
  ["bpharm-admissions", AdmissionsForm, true],
  ["bpharm-examinations", ExamFeeForm, true],
];

export default function App() {
  const { pathname } = useLocation();
  const fullWidth = /^\/(terms(?:-and-conditions)?|privacy(?:-policy)?|refund-policy)\/?$/i.test(pathname);
  return (
    <PortalLayout fullWidth={fullWidth}>
      <Routes>
        <Route path="/" element={import.meta.env.DEV ? <Home /> : <PausedHome />} />

        {feeRoutes.map(([path, Form, pharmacy = false]) => (
          <Route key={path} path={path} element={import.meta.env.DEV ? (
            <>
              <div className="mb-5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 text-sm">
                <Link className="font-semibold text-blue-800 underline" to="/">All payment services</Link>
                <span className="text-slate-600">Local sandbox · Use test details</span>
              </div>
              <Form key={path} pharmacy={pharmacy} />
            </>
          ) : <Navigate to="/" replace />} />
        ))}
        {["test-multi-account", "test-sbi-epay"].map(path => (
          <Route key={path} path={path} element={<Navigate to="/" replace />} />
        ))}
        <Route path="/contact" element={<ContactUs />} />
        <Route path="/about" element={<AboutUs />} />
        <Route path="/faq" element={<FAQ />} />
        <Route path="/terms" element={<TermsAndConditions />} />
        <Route path="/terms-and-conditions" element={<TermsAndConditions />} />
        <Route path="/privacy" element={policiesVisible ? <PolicyDocument draft={privacyDraft} /> : <PrivacyPolicy />} />
        {policiesVisible && <Route path="/privacy-policy" element={<PolicyDocument draft={privacyDraft} />} />}
        {policiesVisible && <Route path="/refund-policy" element={<PolicyDocument draft={refundDraft} />} />}
        <Route path="/history" element={<TransactionHistory />} />

        {/* Payments */}
        <Route path="/payment/return" element={<VerifiedReceipt />} />
        <Route path="/payment/success" element={<VerifiedReceipt />} />
        <Route path="/success" element={<VerifiedReceipt />} />
        <Route path="/payment/failure" element={<VerifiedReceipt />} />
        <Route path="/failure" element={<VerifiedReceipt />} />
        <Route path="/payment/error" element={<ErrorPage />} />

        {/* System pages */}
        <Route path="/page-disabled" element={<PageDisabled />} />
        <Route path="/error/500" element={<ServerError />} />
        <Route path="/system/maintenance" element={<Maintenance500 />} />
        <Route path="/system/server-down" element={<ServerDown />} />

        {/* Catch-all */}
        <Route path="*" element={<NotFound />} />
      </Routes>
    </PortalLayout>
  );
}
