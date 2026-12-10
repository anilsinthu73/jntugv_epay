
import React from "react";
import { Routes, Route, Navigate, useLocation } from "react-router-dom";

import { PortalLayout } from "./layouts/PortalLayout";

// Pages
import { VerifiedReceipt } from "./pages/VerifiedReceipt";
import { Home } from "./pages/Home";
import { Checkout } from "./pages/Checkout";
import { ExamsPortalNotice } from "./pages/ExamsPortalNotice";
import { CertificateCoursesIndex, CertificateCourseForm } from "./pages/forms/CertificateCourses";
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
import { HostelsForm } from "./pages/forms/HostelsForm";

// System / Status pages
import { HttpErrorPage } from "./pages/HttpErrorPage";
import { Maintenance500 } from "./pages/system/Maintenance500";
import { ServerDown } from "./pages/system/ServerDown";

const feeRoutes = [
  ["hostels", HostelsForm],
  ["admissions", AdmissionsForm],
  ["affiliation", AffiliationForm],
  ["challan", ChallanForm],
  ["phd-fee", PhDFeeForm],
  ["bpharm-admissions", AdmissionsForm, true],
];

export default function App() {
  const { pathname } = useLocation();
  const full = /^\/(terms(?:-and-conditions)?|refund-policy|privacy-policy)\/?$/i.test(pathname) ||
    (policiesVisible && /^\/privacy\/?$/i.test(pathname));
  return (
    <PortalLayout variant={full ? "full" : "page"}>
      <Routes>
        <Route path="/" element={<Home />} />

        {feeRoutes.map(([path, Form, pharmacy = false]) => (
          <Route key={path} path={path} element={<Form key={path} pharmacy={pharmacy} />} />
        ))}
        {/* Examination and degree-certificate fees are applied for on exams.jntugv.edu.in. */}
        <Route path="/exam-fee" element={<ExamsPortalNotice />} />
        <Route path="/bpharm-examinations" element={<ExamsPortalNotice />} />
        <Route path="/certificates" element={<ExamsPortalNotice certificates />} />
        {/* Payment page for orders started on a partner portal (signed checkout link). */}
        <Route path="/pay/:token" element={<Checkout />} />
        <Route path="/certificate-courses" element={<CertificateCoursesIndex />} />
        <Route path="/certificate-courses/:slug" element={<CertificateCourseForm />} />
        <Route path="/pgcp" element={<Navigate to="/certificate-courses" replace />} />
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
        <Route path="/error/:code" element={<HttpErrorPage />} />
        <Route path="/system/maintenance" element={<Maintenance500 />} />
        <Route path="/system/server-down" element={<ServerDown />} />

        {/* Catch-all */}
        <Route path="*" element={<NotFound />} />
      </Routes>
    </PortalLayout>
  );
}
