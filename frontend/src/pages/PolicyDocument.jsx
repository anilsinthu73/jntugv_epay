import React, { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { policyLinks } from "../policies/policyConfig";

function headingId(heading) {
  return heading.toLowerCase().replace(/^\d+\.\s*/, "").replace(/[^a-z0-9]+/g, "-").replace(/-$/, "");
}

function inline(text) {
  return text.split(/(\*\*[^*]+\*\*|\*[^*]+\*|https:\/\/\S+|support\.epay@jntugv\.edu\.in)/g)
    .map((part, index) => {
      if (part.startsWith("**")) return <strong key={index}>{part.slice(2, -2)}</strong>;
      if (part.startsWith("*")) return <em key={index}>{part.slice(1, -1)}</em>;
      if (part.startsWith("https://")) return <a key={index} className="underline" href={part}>{part}</a>;
      if (part === "support.epay@jntugv.edu.in") return <a key={index} className="underline" href={`mailto:${part}`}>{part}</a>;
      return part;
    });
}

export function PolicyDocument({ draft }) {
  const [title] = draft.trim().split(/\r?\n/, 1);
  const body = draft.trim().slice(title.length).trim();
  const paragraphs = body.split(/\r?\n\s*\r?\n/);
  const datePrefix = "**Effective Date:** ";
  const dateLine = paragraphs.find(block => block.startsWith(datePrefix));
  const blocks = paragraphs.filter(block => block !== dateLine);
  const sections = blocks.filter(block => block.startsWith("### ")).map(block => block.slice(4));
  const { pathname, hash } = useLocation();
  const mobileIndex = useRef(null);
  const isRefundPolicy = /^\/refund-policy\/?$/i.test(pathname);
  const currentPolicy = policyLinks.find(({ href }) => href === (isRefundPolicy ? "/refund-policy" : "/privacy-policy"));
  const summary = isRefundPolicy
    ? "If your account was debited and the portal shows a failed or pending payment, keep your transaction reference and verify the status before paying again. Refund eligibility depends on University rules and approval."
    : "The University uses your details to process fees, issue receipts, reconcile transactions and resolve payment issues. Enter card details, PINs, passwords and OTPs only on your authorised payment provider’s secure page.";

  useEffect(() => {
    if (!hash) {
      window.scrollTo(0, 0);
      return;
    }
    const target = document.getElementById(hash.slice(1));
    target?.focus({ preventScroll: true });
    target?.scrollIntoView();
  }, [pathname, hash]);

  const sectionLinks = (
    <ul className="mt-2 grid gap-x-6 sm:grid-cols-2 lg:grid-cols-1">
      {sections.map(section => {
        const href = `#${headingId(section)}`;
        const selected = hash === href;
        return (
          <li key={section}>
            <a
              aria-current={selected ? "location" : undefined}
              className={`block border-l-2 px-3 py-3 text-sm text-blue-900 hover:bg-blue-50 focus-visible:outline focus-visible:outline-blue-600 ${selected ? "border-blue-700 bg-blue-50 font-semibold" : "border-transparent"}`}
              href={href}
              onClick={() => { if (mobileIndex.current) mobileIndex.current.open = false; }}
            >
              {section}
            </a>
          </li>
        );
      })}
    </ul>
  );

  return (
    <article className="w-full break-words leading-relaxed text-slate-700">
      <header id="policy-top" tabIndex={-1} className="scroll-mt-24 border-b border-blue-100 bg-gradient-to-b from-blue-50 to-white px-4 py-8 text-center sm:px-8 sm:py-10">
        <nav aria-label="Breadcrumb" className="text-sm text-blue-800">
          <a href="/" className="underline">Payments home</a>
          <span aria-hidden="true" className="mx-2 text-slate-500">/</span>
          <span aria-current="page">{currentPolicy.label}</span>
        </nav>
        <h1 className="mt-3 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">{currentPolicy.label}</h1>
        <p className="mx-auto mt-2 max-w-2xl text-slate-700">{currentPolicy.description}</p>
        {dateLine && (
          <p className="mt-4 text-sm text-slate-700">
            Effective date <span className="ml-1 whitespace-nowrap font-semibold text-slate-900">{dateLine.slice(datePrefix.length)}</span>
          </p>
        )}
      </header>
      <div className="mx-auto grid w-full max-w-3xl gap-6 px-4 py-6 sm:px-8 lg:max-w-6xl lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-10 lg:py-10">
      <details ref={mobileIndex} className="border-y border-slate-200 lg:hidden">
        <summary className="cursor-pointer py-3 font-semibold text-slate-900 focus-visible:outline focus-visible:outline-blue-600">On this page</summary>
        <nav aria-label="Policy sections">{sectionLinks}</nav>
      </details>
      <nav aria-labelledby="policy-index" className="hidden border-r border-slate-200 pr-5 lg:sticky lg:top-24 lg:block lg:max-h-[calc(100dvh-7rem)] lg:self-start lg:overflow-y-auto">
        <h2 id="policy-index" className="font-semibold text-slate-900">On this page</h2>
        {sectionLinks}
      </nav>
      <div className="min-w-0 space-y-4">
      <aside aria-labelledby="policy-summary" className="border-l-4 border-blue-600 pl-4">
        <h2 id="policy-summary" className="font-semibold text-slate-900">In plain language</h2>
        <p className="mt-1">{summary}</p>
      </aside>
      {blocks.map((block, index) => {
        if (block.startsWith("### ")) {
          const heading = block.slice(4);
          return <h2 key={index} id={headingId(heading)} tabIndex={-1} className="scroll-mt-24 border-t border-slate-200 pt-5 text-xl font-semibold text-slate-900 target:text-blue-800 sm:text-2xl">{heading}</h2>;
        }
        if (block === "---") return <hr key={index} />;
        const lines = block.split(/\r?\n/);
        const listAt = lines.findIndex(line => /^(- |\d+\. )/.test(line));
        if (listAt !== -1) {
          const List = lines[listAt].startsWith("- ") ? "ul" : "ol";
          return (
            <div key={index}>
              {listAt > 0 && <p>{inline(lines.slice(0, listAt).join(" "))}</p>}
              <List className={List === "ul" ? "ml-6 list-disc" : "ml-6 list-decimal"}>
                {lines.slice(listAt).map((line, item) => <li key={item}>{inline(line.replace(/^(- |\d+\. )/, ""))}</li>)}
              </List>
            </div>
          );
        }
        return <p key={index} className="whitespace-pre-line">{inline(block)}</p>;
      })}
      <nav aria-label="Related payment pages" className="flex flex-wrap gap-x-6 border-t border-slate-200 pt-3 text-sm text-blue-800">
        <a className="py-3 underline underline-offset-4" href="#policy-top">Back to top</a>
        {policyLinks.filter(link => link !== currentPolicy).map(({ href, label }) => (
          <a className="py-3 underline underline-offset-4" key={href} href={href}>{label}</a>
        ))}
      </nav>
      </div>
      </div>
    </article>
  );
}
