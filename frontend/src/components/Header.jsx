import React, { useRef } from "react";
import { Link, NavLink } from "react-router-dom";
import { policiesVisible, policyLinks } from "../policies/policyConfig";
import styles from "../styles/components/Header.module.css";

// Support navigation items for the portal menu
const support = [
  ["/history", "Transaction history"],
  ["/faq", "Frequently asked questions"],
  ["/contact", "Contact support"],
  ["/about", "About the portal"]
];

export function Header() {
  const menu = useRef(null);
  const policies = policiesVisible
    ? policyLinks.map(({ href, label }) => [href, label])
    : [["/privacy", "Privacy Policy"], ["/terms", "Terms & Conditions"]];

  return (
    <>
      <header className={`${styles.header} academic-masthead sticky top-0 z-40`}>
        <div className="mx-auto flex min-h-16 max-w-screen-xl items-center justify-between gap-3 px-4 py-2 sm:min-h-20 sm:px-8">
          <Link to="/" className="flex min-w-0 items-center gap-2 rounded-md sm:gap-3">
            <img src="/jntugv-logo.png" alt="" width="44" height="44" className="h-11 w-11 shrink-0 object-contain" />
            <span className="academic-brand text-base leading-tight sm:text-xl">
              JNTU-GV e-Payment Portal
              <span className="mt-1 hidden font-sans text-xs font-normal text-slate-200 md:block">
                Jawaharlal Nehru Technological University Gurajada, Vizianagaram
              </span>
            </span>
          </Link>
          <nav aria-label="Main navigation" className="flex shrink-0 items-center gap-2 sm:gap-4">
            <NavLink to="/history" className="hidden rounded-md px-3 py-3 text-sm font-semibold text-blue-900 hover:bg-blue-50 sm:block">
              Transaction history
            </NavLink>
            <NavLink to="/contact" className="hidden rounded-md px-3 py-3 text-sm font-semibold text-blue-900 hover:bg-blue-50 lg:block">
              Contact support
            </NavLink>
            <button
              type="button"
              aria-haspopup="dialog"
              aria-controls="portal-menu"
              onClick={() => menu.current.showModal()}
              className="min-h-11 rounded-lg bg-blue-900 px-3 text-sm font-semibold text-white hover:bg-blue-800 sm:px-4"
            >
              Menu
            </button>
          </nav>
        </div>
      </header>

      <dialog
        ref={menu}
        id="portal-menu"
        aria-labelledby="portal-menu-title"
        className="fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-none w-full max-w-sm overflow-y-auto bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-950/50"
      >
        <div className="sticky top-0 flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-3">
          <h2 id="portal-menu-title" className="text-lg font-bold">Portal menu</h2>
          <form method="dialog">
            <button className="min-h-11 rounded-lg border border-slate-300 px-3 text-sm font-semibold hover:bg-slate-50">Close</button>
          </form>
        </div>
        <nav aria-label="Portal pages" className="space-y-5 px-5 py-4">
          <MenuLink path="/" label="Payments home" close={() => menu.current.close()} />
          {[
            ["Help and transactions", support],
            ["Payment policies", policies]
          ].map(([title, links]) => (
            <section key={title}>
              <h3 className="border-b border-slate-200 pb-2 text-sm font-bold text-slate-600">{title}</h3>
              {links.map(([path, label]) => (
                <MenuLink key={path} path={path} label={label} close={() => menu.current.close()} />
              ))}
            </section>
          ))}
        </nav>
      </dialog>
    </>
  );
}

function MenuLink({ path, label, close }) {
  return (
    <NavLink
      to={path}
      end
      onClick={close}
      className={({ isActive }) =>
        `block min-h-11 rounded-md px-3 py-3 text-sm font-medium ${isActive ? "bg-blue-50 text-blue-900" : "hover:bg-slate-50"}`
      }
    >
      {label}
    </NavLink>
  );
}
