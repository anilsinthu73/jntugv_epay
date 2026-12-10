import React from "react";

// Primary action button. Pass variant="outline" for a secondary action; block is the default for forms.
export function Button({ children, className = "", loading, loadingText = "Processing…", variant = "primary", block = true, ...props }) {
  return (
    <button
      {...props}
      disabled={loading || props.disabled}
      aria-busy={loading || undefined}
      className={`btn btn-${variant}${block ? " btn-block" : ""} ${className}`.trim()}
    >
      {loading ? loadingText : children}
    </button>
  );
}
