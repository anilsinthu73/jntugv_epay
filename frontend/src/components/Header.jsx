import React, { useRef } from "react";
import { Link, NavLink } from "react-router-dom";
import { policiesVisible, policyLinks } from "../policies/policyConfig";
import { SITE } from "../config/site";
import { Icon } from "./Icon";

const primary = [
  ["/", "Payments", "home"],
  ["/history", "Transaction history", "history"],
  ["/faq", "Help & FAQ", "help"],
  ["/contact", "Contact", "phone"],
];

const support = [
  ["/history", "Transaction history", "history"],
  ["/faq", "Frequently asked questions", "help"],
  ["/contact", "Contact support", "phone"],
  ["/about", "About the portal", "info"],
];

export function Header() {
  const menu = useRef(null);
  const close = () => menu.current?.close();
  const policies = (policiesVisible
    ? policyLinks.map(({ href, label }) => [href, label])
    : [["/privacy", "Privacy Policy"], ["/terms", "Terms & Conditions"]]).map(([href, label]) => [href, label, "document"]);

  return (
    <>
      <div className="gov-strip">
        <div className="container">
          <span className="gov-strip-secure"><Icon name="shield" /><span className="gov-strip-long">Official fee payment portal of {SITE.universityShort} · </span>Payments secured by {SITE.gateway}</span>
          <a className="gov-strip-site" href={SITE.website} target="_blank" rel="noopener noreferrer">{SITE.websiteLabel} ↗</a>
        </div>
      </div>

      <header className="masthead">
        <div className="container">
          <Link to="/" className="brand" aria-label={`${SITE.universityShort} ${SITE.portal} home`}>
            <img className="brand-seal" src="/jntugv-logo.png" alt="" width="52" height="52" />
            <span className="brand-text">
              <span className="brand-university">{SITE.university}</span>
              <span className="brand-university-short">{SITE.universityShort}</span>
              <span className="brand-portal">{SITE.portal}</span>
            </span>
          </Link>
          <nav className="mainnav" aria-label="Main navigation">
            {primary.map(([to, label]) => (
              <NavLink key={to} to={to} end>{label}</NavLink>
            ))}
            <button
              type="button"
              className="menu-button"
              aria-haspopup="dialog"
              aria-controls="portal-menu"
              onClick={() => menu.current.showModal()}
            >
              <Icon name="menu" />Menu
            </button>
          </nav>
        </div>
      </header>

      <dialog ref={menu} id="portal-menu" className="drawer" aria-labelledby="portal-menu-title"
        onClick={event => { if (event.target === menu.current) close(); }}>
        <div className="drawer-head">
          <h2 id="portal-menu-title">Portal menu</h2>
          <form method="dialog"><button className="drawer-close">Close</button></form>
        </div>
        <nav aria-label="Portal pages">
          <MenuLink path="/" label="All payment services" icon="home" close={close} />
          {[["Help and transactions", support], ["Payment policies", policies]].map(([title, links]) => (
            <section key={title}>
              <h3>{title}</h3>
              {links.map(([path, label, icon]) => <MenuLink key={path} path={path} label={label} icon={icon} close={close} />)}
            </section>
          ))}
        </nav>
      </dialog>
    </>
  );
}

function MenuLink({ path, label, icon, close }) {
  return (
    <NavLink to={path} end onClick={close}>
      <Icon name={icon} />{label}
    </NavLink>
  );
}
