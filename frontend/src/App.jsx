
import React from "react";
import "./index.css";
import { Routes, Route, Navigate, useLocation } from "react-router-dom";

import { PortalLayout } from "./layouts/PortalLayout";

// Pages
import { Home } from "./pages/Home";
import { PaymentReturn } from "./pages/PaymentReturn";
import { Success } from "./pages/Success";
import { Failure } from "./pages/Failure";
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
import { ExamFeeForm } from "./pages/forms/ExamFeeForm";
import { CertificatesForm } from "./pages/forms/CertificatesForm";
import { HostelsForm } from "./pages/forms/HostelsForm";
import { AdmissionsForm } from "./pages/forms/AdmissionsForm";
import { AffiliationForm } from "./pages/forms/AffiliationForm";
import { ChallanForm } from "./pages/forms/ChallanForm";
import { PhDFeeForm } from "./pages/forms/PhDFeeForm";

// System / Status pages
import { ServerError } from "./pages/ServerError";
import { Maintenance500 } from "./pages/system/Maintenance500";
import { ServerDown } from "./pages/system/ServerDown";

// Hooks

export default function App() {
  const { pathname } = useLocation();
  const fullWidth = /^\/(terms(?:-and-conditions)?|privacy(?:-policy)?|refund-policy)\/?$/i.test(pathname);
  return (
    <PortalLayout fullWidth={fullWidth}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/exam-fee" element={<ExamFeeForm />} />
        <Route path="/certificates" element={<CertificatesForm />} />
        <Route path="/hostels" element={<HostelsForm />} />
        <Route path="/admissions" element={<AdmissionsForm />} />
        <Route path="/affiliation" element={<AffiliationForm />} />
        <Route path="/challan" element={<ChallanForm />} />
        <Route path="/phd-fee" element={<PhDFeeForm />} />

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
        <Route path="/payment/return" element={<PaymentReturn />} />
        <Route path="/payment/success" element={<Success />} />
        <Route path="/success" element={<Success />} />
        <Route path="/payment/failure" element={<Failure />} />
        <Route path="/failure" element={<Failure />} />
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
