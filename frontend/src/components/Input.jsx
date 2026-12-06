import { useId } from "react";
import styles from "../styles/components/Input.module.css";

export function Input({ label, error, className = "", id, ...props }) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const errorId = `${inputId}-error`;
  const describedBy = [props["aria-describedby"], error && errorId].filter(Boolean).join(" ");

  return (
    <div className="mb-4">
      {label && (
        <label htmlFor={inputId} className="mb-1 block text-sm font-semibold text-slate-800">
          {label}
        </label>
      )}

      <input
        {...props}
        id={inputId}
        aria-invalid={error ? true : props["aria-invalid"]}
        aria-describedby={describedBy || undefined}
        className={`${styles.input} ${error ? styles.inputError : ""} ${className}`.trim()}
      />

      {error && <p id={errorId} className={styles.errorMsg}>{error}</p>}
    </div>
  );
}
