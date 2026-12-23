
import React, { Suspense, lazy } from "react";
import { Routes, Route, Navigate, useLocation } from "react-router-dom";

import { PortalLayout } from "./layouts/PortalLayout";

// Pages
import { VerifiedReceipt } from "./pages/VerifiedReceipt";
import { Home } from "./pages/Home";
import { Checkout } from "./pages/Checkout";
import { Preview } from "./pages/Preview";
import { ServiceGate } from "./components/ServiceGate";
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
import { Contributors } from "./pages/Contributors";
import { FAQ } from "./pages/FAQ";
import { TermsAndConditions } from "./pages/TermsAndConditions";
import { PrivacyPolicy } from "./pages/PrivacyPolicy";
import { PolicyDocument } from "./pages/PolicyDocument";
import { policiesVisible } from "./policies/policyConfig";
import privacyDraft from "./policies/privacy.md?raw";
import refundDraft from "./policies/refund.md?raw";
import termsDraft from "./policies/terms.md?raw";
import { TransactionHistory } from "./pages/TransactionHistory";
import { HostelsForm } from "./pages/forms/HostelsForm";

// System / Status pages
import { HttpErrorPage } from "./pages/HttpErrorPage";
import { Maintenance500 } from "./pages/system/Maintenance500";
import { ServerDown } from "./pages/system/ServerDown";

// Admin panel: its own layout, loaded only when /admin is opened.
const AdminApp = lazy(() => import("./admin/AdminApp"));

// [path, form, fee category (opened by PUBLIC_SERVICES or preview mode), pharmacy?]
const feeRoutes = [
  ["hostels", HostelsForm, "HOSTEL_FEE"],
  ["admissions", AdmissionsForm, "ADMISSION"],
  ["affiliation", AffiliationForm, "AFFILIATION"],
  ["challan", ChallanForm, "OTHER_FEE"],
  ["phd-fee", PhDFeeForm, "PHD_FEE"],
  ["bpharm-admissions", AdmissionsForm, "ADMISSION", true],
];

export default function App() {
  const { pathname } = useLocation();
  if (/^\/admin(\/|$)/.test(pathname)) {
    return <Suspense fallback={null}><Routes><Route path="/admin/*" element={<AdminApp />} /></Routes></Suspense>;
  }
  // Published policies use the normal page layout; only the old full-width Terms page (before approval) does not.
  const full = !policiesVisible && /^\/terms(?:-and-conditions)?\/?$/i.test(pathname);
  return (
    <PortalLayout variant={full ? "full" : "page"}>
      <Routes>
        <Route path="/" element={<Home />} />

        {feeRoutes.map(([path, Form, category, pharmacy = false]) => (
          <Route key={path} path={path} element={<ServiceGate category={category}><Form key={path} pharmacy={pharmacy} /></ServiceGate>} />
        ))}
        {/* Examination and degree-certificate fees are applied for on exams.jntugv.edu.in. */}
        <Route path="/exam-fee" element={<ExamsPortalNotice />} />
        <Route path="/bpharm-examinations" element={<ExamsPortalNotice />} />
        <Route path="/certificates" element={<ExamsPortalNotice certificates />} />
        {/* Payment page for orders started on a partner portal (signed checkout link). */}
        <Route path="/pay/:token" element={<Checkout />} />
        <Route path="/certificate-courses" element={<ServiceGate category="PGCP_COURSE"><CertificateCoursesIndex /></ServiceGate>} />
        <Route path="/certificate-courses/:slug" element={<ServiceGate category="PGCP_COURSE"><CertificateCourseForm /></ServiceGate>} />
        <Route path="/preview" element={<Preview />} />
        <Route path="/pgcp" element={<Navigate to="/certificate-courses" replace />} />
        <Route path="/contact" element={<ContactUs />} />
        <Route path="/about" element={<AboutUs />} />
        <Route path="/contributors" element={<Contributors />} />
        <Route path="/faq" element={<FAQ />} />
        <Route path="/terms" element={policiesVisible ? <PolicyDocument draft={termsDraft} policy="terms" /> : <TermsAndConditions />} />
        <Route path="/terms-and-conditions" element={policiesVisible ? <PolicyDocument draft={termsDraft} policy="terms" /> : <TermsAndConditions />} />
        <Route path="/privacy" element={policiesVisible ? <PolicyDocument draft={privacyDraft} policy="privacy" /> : <PrivacyPolicy />} />
        {policiesVisible && <Route path="/privacy-policy" element={<PolicyDocument draft={privacyDraft} policy="privacy" />} />}
        {policiesVisible && <Route path="/refund-policy" element={<PolicyDocument draft={refundDraft} policy="refund" />} />}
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
