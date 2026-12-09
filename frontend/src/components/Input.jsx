import React, { useId } from "react";

export function Input({ label, error, className = "", id, ...props }) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const errorId = `${inputId}-error`;
  const describedBy = [props["aria-describedby"], error && errorId].filter(Boolean).join(" ");

  return (
    <div className="field" style={{ marginBottom: "1rem" }}>
      {label && (
        <label htmlFor={inputId}>
          {label}{props.required && <span aria-hidden="true" style={{ color: "var(--danger)" }}> *</span>}
        </label>
      )}
      <input
        {...props}
        id={inputId}
        aria-invalid={error ? true : props["aria-invalid"]}
        aria-describedby={describedBy || undefined}
        className={`field-control ${className}`.trim()}
      />
      {error && <p id={errorId} className="form-error" style={{ margin: ".35rem 0 0", padding: ".4rem .6rem" }}>{error}</p>}
    </div>
  );
}
