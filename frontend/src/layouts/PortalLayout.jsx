import React, { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { Header } from "../components/Header";
import { Footer } from "../components/Footer";

export function PortalLayout({ children, fullWidth = false }) {
  const { pathname } = useLocation();
  useEffect(() => {
    const heading = document.querySelector("#portal-content h1, #portal-content h2");
    document.title = heading ? `${heading.textContent.trim()} | JNTU-GV e-Pay` : "JNTU-GV e-Pay";
    if (!window.location.hash) window.scrollTo(0, 0);
  }, [pathname]);
  return (
    <div className="academic-shell flex min-h-screen flex-col">
      <a href="#portal-content" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-2 focus:z-50 focus:rounded-lg focus:bg-white focus:p-3 focus:text-blue-900">
        Skip to main content
      </a>
      <Header />
      {!import.meta.env.DEV && <aside aria-label="Payment service status" className="bg-amber-100 px-4 py-3 text-center text-sm text-amber-950">
        <strong>Online payments are temporarily paused.</strong>{" "}
        <code className="inline-block">JNTU-GV_PAY_PAUSE</code>
      </aside>}
      <main id="portal-content" tabIndex={-1} className={`portal-content min-w-0 flex-1 scroll-mt-24 ${fullWidth ? "bg-white" : "mx-auto w-full max-w-screen-xl px-3 py-5 sm:px-6 sm:py-8 lg:px-8"}`}>
        {fullWidth ? children : (
          <div className="academic-sheet min-w-0 bg-white p-4 sm:p-7 lg:p-10">
            {children}
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
}
