import React from "react";

// Inline line icons (24px grid, stroke = currentColor). Kept local: no icon fonts or CDNs.
const paths = {
  shield: "M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6l7-3z M9 12l2 2 4-4",
  lock: "M6 11h12v9H6z M8.5 11V8a3.5 3.5 0 017 0v3",
  exam: "M8 3h8l3 3v15H5V3h3z M8 9h8 M8 13h8 M8 17h5",
  certificate: "M4 4h16v12H4z M8 8h8 M8 11h5 M15 15l-1.5 5 2.5-1.5 2.5 1.5L17 15",
  cap: "M2 9l10-5 10 5-10 5L2 9z M6 11v5c3 2 9 2 12 0v-5 M22 9v5",
  research: "M10 3v6l-5 9a2 2 0 002 3h10a2 2 0 002-3l-5-9V3 M8 3h8 M7.5 14h9",
  course: "M4 5h7a2 2 0 012 2v13a2 2 0 00-2-2H4z M20 5h-7a2 2 0 00-2 2v13a2 2 0 012-2h7z",
  pharmacy: "M10 3h4v5h5v4h-5v5h-4v-5H5V8h5z",
  building: "M3 21h18 M5 21V8l7-5 7 5v13 M9 21v-6h6v6 M9 10h.01 M15 10h.01",
  bed: "M3 18V7 M3 14h18v4 M21 14v-2a3 3 0 00-3-3h-7v5 M7 11.5h.01",
  receipt: "M6 3h12v18l-3-2-3 2-3-2-3 2z M9 8h6 M9 12h6 M9 16h3",
  check: "M5 12.5l4.5 4.5L19 7",
  checkCircle: "M12 21a9 9 0 100-18 9 9 0 000 18z M8 12.5l2.7 2.7L16 10",
  xCircle: "M12 21a9 9 0 100-18 9 9 0 000 18z M9 9l6 6 M15 9l-6 6",
  clock: "M12 21a9 9 0 100-18 9 9 0 000 18z M12 7v5l3 2",
  alert: "M12 3l10 18H2L12 3z M12 10v4 M12 17.5h.01",
  info: "M12 21a9 9 0 100-18 9 9 0 000 18z M12 11v5 M12 7.5h.01",
  wrench: "M14.5 5.5a4 4 0 015 5L10 20a2.1 2.1 0 01-3-3l9.5-9.5 M14.5 5.5L17 8",
  plug: "M9 3v5 M15 3v5 M6 8h12v3a6 6 0 01-12 0z M12 17v4",
  search: "M11 18a7 7 0 100-14 7 7 0 000 14z M20 20l-4-4",
  arrowRight: "M5 12h14 M13 6l6 6-6 6",
  arrowLeft: "M19 12H5 M11 6l-6 6 6 6",
  home: "M3 11l9-7 9 7 M5 10v10h14V10",
  phone: "M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2",
  mail: "M3 5h18v14H3z M3 6l9 7 9-7",
  print: "M7 8V3h10v5 M6 17H4v-7h16v7h-2 M7 14h10v7H7z",
  refresh: "M20 11a8 8 0 10-2.3 5.7 M20 4v7h-7",
  history: "M3 12a9 9 0 103-6.7 M3 4v5h5 M12 7v5l3 2",
  help: "M12 21a9 9 0 100-18 9 9 0 000 18z M9.5 9.5a2.5 2.5 0 114 2c-1 .6-1.5 1.2-1.5 2.5 M12 17.5h.01",
  menu: "M4 7h16 M4 12h16 M4 17h16",
  bank: "M3 10l9-6 9 6 M5 10v8 M9.5 10v8 M14.5 10v8 M19 10v8 M3 21h18",
  document: "M7 3h7l5 5v13H7z M14 3v5h5",
  ban: "M12 21a9 9 0 100-18 9 9 0 000 18z M5.6 5.6l12.8 12.8"
};

export function Icon({ name, className = "", title }) {
  return (
    <svg
      className={`icon ${className}`.trim()}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden={title ? undefined : true}
      role={title ? "img" : undefined}
    >
      {title && <title>{title}</title>}
      <path d={paths[name] || paths.info} />
    </svg>
  );
}
