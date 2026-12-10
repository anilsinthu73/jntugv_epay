import React, { useId } from "react";

export function Select({ label, required, options = [], className = "", id, ...props }) {
  const generatedId = useId();
  const selectId = id ?? generatedId;
  return (
    <div className="field" style={{ marginBottom: "1rem" }}>
      {label && (
        <label htmlFor={selectId}>
          {label}{required && <span aria-hidden="true" style={{ color: "var(--danger)" }}> *</span>}
        </label>
      )}
      <select {...props} id={selectId} required={required} className={`field-control ${className}`.trim()}>
        {options.map((opt) => (
          <option key={opt.value ?? opt} value={opt.value ?? opt}>
            {opt.label ?? opt}
          </option>
        ))}
      </select>
    </div>
  );
}
