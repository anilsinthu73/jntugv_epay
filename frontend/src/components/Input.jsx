import { useId } from "react";

export function Input({ label, error, className = "", id, ...props }) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const errorId = `${inputId}-error`;
  const describedBy = [props["aria-describedby"], error && errorId].filter(Boolean).join(" ");
  return (
    <div className="mb-4">
      {label && <label htmlFor={inputId} className="mb-1 block text-sm font-semibold text-slate-800">{label}</label>}

      <input
        {...props}
        id={inputId}
        aria-invalid={error ? true : props["aria-invalid"]}
        aria-describedby={describedBy || undefined}
        className={`
          min-h-11 w-full rounded-lg border bg-white px-3 py-2 text-base text-gray-950
          ${error ? "border-red-500" : "border-gray-300"}
          focus:outline-none focus:ring-2 
          ${error ? "focus:ring-red-500" : "focus:ring-blue-500"}
          ${className}
        `}
      />

      {error && <p id={errorId} className="mt-1 text-sm text-red-700">{error}</p>}
    </div>
  );
}
