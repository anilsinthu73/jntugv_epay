import { PreviewBanner } from "../components/ServiceGate";
import { MaintenanceBanner } from "../components/MaintenanceBanner";
import React, { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { Header } from "../components/Header";
import { Footer } from "../components/Footer";
import { Icon } from "../components/Icon";
import { SITE } from "../config/site";

/**
 * variant:
 *  - "page"     fee forms, home, receipts and status pages (they draw their own cards)
 *  - "document" text pages (about, FAQ, contact, policies) on a white sheet
 *  - "full"     full-width policy documents
 */
export function PortalLayout({ children, variant = "page" }) {
  const { pathname } = useLocation();
  useEffect(() => {
    const heading = document.querySelector("#portal-content h1");
    document.title = heading ? `${heading.textContent.trim()} | ${SITE.universityShort} ${SITE.portal}` : `${SITE.universityShort} ${SITE.portal}`;
    if (!window.location.hash) window.scrollTo(0, 0);
  }, [pathname]);

  return (
    <div className="shell">
      <a href="#portal-content" className="skip-link">Skip to main content</a>
      <Header />
      <main id="portal-content" tabIndex={-1} className={`main portal-content${variant === "full" ? " full" : ""}`}>
        {variant === "full" ? children : (
          <div className="container">
            <MaintenanceBanner />
            <PreviewBanner />
            {variant === "document" ? <div className="sheet prose">{children}</div> : children}
          </div>
        )}
      </main>
      {variant !== "full" && <TrustBand />}
      <Footer />
    </div>
  );
}

function TrustBand() {
  return (
    <section className="trust-band" aria-label="Payment security">
      <ul className="container">
        <li><Icon name="lock" /><span><strong>Bank-grade security</strong>UPI, card and net-banking details are entered only on {SITE.gateway}.</span></li>
        <li><Icon name="shield" /><span><strong>Status from the bank</strong>Your receipt shows the status {SITE.gateway} reports for your order.</span></li>
        <li><Icon name="receipt" /><span><strong>Instant receipt</strong>Keep the order reference shown after payment for any query.</span></li>
      </ul>
    </section>
  );
}
