import React, { useId } from "react";

export function Select({ label, required, options = [], className = "", id, ...props }) {
  const generatedId = useId();
  const selectId = id ?? generatedId;
  return (
    <div className="mb-4">
      {label && (
        <label htmlFor={selectId} className="mb-1 block text-sm font-semibold text-slate-800">
          {label} {required && <span className="text-red-600">*</span>}
        </label>
      )}

      <select
        {...props}
        id={selectId}
        required={required}
        className={`
          min-h-11 w-full px-3 py-2
          border border-gray-300 rounded-lg 
          bg-white text-base text-gray-800
          focus:outline-none 
          focus:ring-2 focus:ring-blue-500 
          focus:border-blue-500
          transition-all duration-200
          ${className}
        `}
      >
        {options.map((opt) => (
          <option key={opt.value ?? opt} value={opt.value ?? opt}>
            {opt.label ?? opt}
          </option>
        ))}
      </select>
    </div>
  );
}
