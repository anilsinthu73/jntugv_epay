import React from "react";
import { Link } from "react-router-dom";
import styles from "../styles/components/CardTile.module.css";

export function CardTile({ to, title, desc, icon }) {
  return (
    <Link
      to={to}
      className={`${styles.root} flex h-full min-w-0 items-start gap-4 rounded-xl border border-slate-200 bg-white p-4 hover:border-blue-400 hover:bg-blue-50/50 motion-safe:transition-colors sm:p-5`}
    >
      {/* ICON */}
      <div aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-2xl">
        {icon}
      </div>

      {/* TEXT CONTENT */}
      <div className="min-w-0">
        <h3 className="text-lg font-semibold text-gray-800">{title}</h3>
        <p className="text-sm text-gray-600">{desc}</p>
      </div>
    </Link>
  );
}

import { Link } from "react-router-dom";

export function CardTile({ to, title, desc, icon }) {
  return (
    <Link
      to={to}
      className={`
        flex h-full min-w-0 items-start gap-4 rounded-xl border border-slate-200 bg-white p-4
        hover:border-blue-400 hover:bg-blue-50/50 motion-safe:transition-colors sm:p-5
      `}
    >
      {/* ICON */}
      <div aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-2xl">
        {icon}
      </div>

      {/* TEXT CONTENT */}
      <div className="min-w-0">
        <h3 className="text-lg font-semibold text-gray-800">{title}</h3>
        <p className="text-sm text-gray-600">{desc}</p>
      </div>
    </Link>
  );
}
