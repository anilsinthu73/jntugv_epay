import React from "react";

const DEFAULT_STEPS = ["Enter details", "Review fee", "Pay securely with SBI ePay"];

/**
 * Standard page heading used by every fee page.
 * steps: true for the default three payment steps, an array for custom ones, or omit.
 * aside: optional small panel on the right (e.g. a reference number).
 */
export function PageHero({ eyebrow = "JNTU-GV · Secure fee payment", title, children, steps, aside }) {
  const list = steps === true ? DEFAULT_STEPS : steps;
  return (
    <header className="page-hero">
      <div className="page-hero-inner">
        <div className="page-hero-text">
          <p className="eyebrow">{eyebrow}</p>
          <h1>{title}</h1>
          {children && <p>{children}</p>}
          {list && (
            <ol className="steps" aria-label="Payment steps">
              {list.map((step, i) => (
                <li key={step} className={i === 0 ? "active" : undefined}><span>{i + 1}</span>{step}</li>
              ))}
            </ol>
          )}
        </div>
        {aside && <div className="page-hero-aside">{aside}</div>}
      </div>
    </header>
  );
}
