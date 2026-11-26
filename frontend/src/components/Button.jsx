import React from "react";

export function Button({ children, className = "", loading, ...props }) {
  return (
    <button
      {...props}
      disabled={loading || props.disabled}
      className={`
        min-h-11 w-full rounded-lg px-4 py-2.5
        bg-blue-600 text-white font-semibold text-sm
        shadow-sm
        hover:bg-blue-700 
        disabled:cursor-not-allowed disabled:bg-slate-600
        motion-safe:transition-colors
        ${className}
      `}
    >
      {loading ? "Processing..." : children}
    </button>
  );
}
