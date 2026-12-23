import React, { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { policyLinks } from "../policies/policyConfig";
import { Icon } from "../components/Icon";

function headingId(heading) {
  return heading.toLowerCase().replace(/^\d+\.\s*/, "").replace(/[^a-z0-9]+/g, "-").replace(/-$/, "");
}

function inline(text) {
  // A web address stops before a closing bracket or end-of-sentence punctuation.
  return text.split(/(\*\*[^*]+\*\*|\*[^*]+\*|https:\/\/[^\s)]*[^\s).,;:]|support\.epay@jntugv\.edu\.in)/g)
    .map((part, index) => {
      if (part.startsWith("**")) return <strong key={index}>{part.slice(2, -2)}</strong>;
      if (part.startsWith("*")) return <em key={index}>{part.slice(1, -1)}</em>;
      if (part.startsWith("https://")) return <a key={index} href={part}>{part}</a>;
      if (part === "support.epay@jntugv.edu.in") return <a key={index} href={`mailto:${part}`}>{part}</a>;
      return part;
    });
}

// "**A. Personal Information**" on a line of its own is a sub-heading.
const isSubheading = (line) => /^\*\*[^*]+\*\*$/.test(line.trim());

function Block({ block }) {
  if (block === "---") return <hr />;
  const lines = block.split(/\r?\n/);
  const listAt = lines.findIndex(line => /^(- |\d+\. )/.test(line));
  const lead = listAt === -1 ? lines : lines.slice(0, listAt);
  const leadNode = lead.length === 1 && isSubheading(lead[0])
    ? <h3>{lead[0].trim().slice(2, -2)}</h3>
    : lead.length > 0 && <p className="policy-lines">{inline(lead.join("\n"))}</p>;
  if (listAt === -1) return leadNode;
  const List = lines[listAt].startsWith("- ") ? "ul" : "ol";
  return (
    <>
      {leadNode}
      <List>
        {lines.slice(listAt).map((line, item) => <li key={item}>{inline(line.replace(/^(- |\d+\. )/, ""))}</li>)}
      </List>
    </>
  );
}

/**
 * One layout for every published policy (privacy, terms, refund): the policy text comes from a Markdown draft
 * in src/policies/; "### " lines are numbered sections, "**Effective Date:** " sets the date shown at the top.
 */
export function PolicyDocument({ draft, policy }) {
  const [title] = draft.trim().split(/\r?\n/, 1);
  const paragraphs = draft.trim().slice(title.length).trim().split(/\r?\n\s*\r?\n/);
  const datePrefix = "**Effective Date:** ";
  const dateLine = paragraphs.find(block => block.startsWith(datePrefix));
  const blocks = paragraphs.filter(block => block !== dateLine);

  // Group blocks into the preamble (before the first section) and numbered sections.
  const preamble = [];
  const sections = [];
  for (const block of blocks) {
    if (block.startsWith("### ")) {
      const heading = block.slice(4);
      sections.push({ heading, id: headingId(heading), blocks: [] });
    } else if (sections.length) sections[sections.length - 1].blocks.push(block);
    else preamble.push(block);
  }

  const current = policyLinks.find(p => p.key === policy) || policyLinks[0];
  const { pathname, hash } = useLocation();
  const mobileIndex = useRef(null);
  const [active, setActive] = useState(sections[0]?.id);
  const [showTop, setShowTop] = useState(false);

  useEffect(() => {
    if (!hash) {
      window.scrollTo(0, 0);
      return;
    }
    const target = document.getElementById(hash.slice(1));
    target?.focus({ preventScroll: true });
    target?.scrollIntoView();
  }, [pathname, hash]);

  // Highlight the section being read in the contents list.
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return undefined;
    const seen = new Map();
    const observer = new IntersectionObserver((entries) => {
      entries.forEach(e => seen.set(e.target.id, e.isIntersecting));
      const first = sections.find(s => seen.get(s.id));
      if (first) setActive(first.id);
    }, { rootMargin: "-90px 0px -60% 0px" });
    sections.forEach(s => { const el = document.getElementById(s.id); if (el) observer.observe(el); });
    const onScroll = () => setShowTop(window.scrollY > 900);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => { observer.disconnect(); window.removeEventListener("scroll", onScroll); };
  }, [pathname]); // eslint-disable-line react-hooks/exhaustive-deps

  const contents = (
    <ol className="policy-toc-list">
      {sections.map(({ heading, id }) => (
        <li key={id}>
          <a
            href={`#${id}`}
            aria-current={active === id ? "location" : undefined}
            onClick={() => { if (mobileIndex.current) mobileIndex.current.open = false; }}
          >
            {heading}
          </a>
        </li>
      ))}
    </ol>
  );

  return (
    <article className="policy-page">
      <nav aria-label="Breadcrumb" className="policy-breadcrumb">
        <Link to="/">Payments home</Link>
        <span aria-hidden="true">/</span>
        <span>Policies</span>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{current.label}</span>
      </nav>

      <header id="policy-top" tabIndex={-1} className="page-hero policy-hero">
        <div className="page-hero-inner">
          <div className="page-hero-text">
            <p className="eyebrow">JNTU-GV · Payment policies</p>
            <h1>{current.label}</h1>
            <p>{current.description}</p>
          </div>
          <div className="page-hero-aside">
            {dateLine
              ? <>Effective date<br /><strong>{dateLine.slice(datePrefix.length)}</strong></>
              : <>Applies to all payments<br /><strong>on pay.jntugv.edu.in</strong></>}
          </div>
        </div>
      </header>

      <nav aria-label="Payment policies" className="policy-switch">
        {policyLinks.map(p => (
          <Link key={p.key} to={p.href} aria-current={p.key === current.key ? "page" : undefined}>
            <span className="policy-switch-long">{p.label}</span>
            <span className="policy-switch-short">{p.short}</span>
          </Link>
        ))}
      </nav>

      <div className="policy-layout">
        <details ref={mobileIndex} className="policy-toc-mobile">
          <summary>On this page · {sections.length} sections</summary>
          <nav aria-label="Policy sections">{contents}</nav>
        </details>
        <nav aria-labelledby="policy-index" className="policy-toc">
          <h2 id="policy-index">On this page</h2>
          {contents}
          <button type="button" className="policy-print" onClick={() => window.print()}>
            <Icon name="print" />Print or save as PDF
          </button>
        </nav>

        <div className="policy-body">
          <aside aria-labelledby="policy-summary" className="notice notice-info policy-summary">
            <Icon name="info" />
            <div>
              <h2 id="policy-summary">In plain language</h2>
              <p>{current.summary}</p>
            </div>
          </aside>

          <div className="policy-preamble">
            {preamble.map((block, i) => <Block key={i} block={block} />)}
          </div>

          {sections.map(({ heading, id, blocks: body }) => (
            <section key={id} className="policy-section" aria-labelledby={id}>
              <h2 id={id} tabIndex={-1}>{heading}</h2>
              {body.map((block, i) => <Block key={i} block={block} />)}
            </section>
          ))}

          <footer className="policy-foot">
            <p>Questions about this policy? Write to <a href="mailto:support.epay@jntugv.edu.in">support.epay@jntugv.edu.in</a>.</p>
            <nav aria-label="Other payment policies">
              {policyLinks.filter(p => p.key !== current.key).map(p => (
                <Link key={p.key} className="link-arrow" to={p.href}>{p.label} →</Link>
              ))}
            </nav>
          </footer>
        </div>
      </div>

      {showTop && (
        <a href="#policy-top" className="policy-to-top" aria-label="Back to top">↑</a>
      )}
    </article>
  );
}
