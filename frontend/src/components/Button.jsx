import React from "react";
import styles from "../styles/components/Button.module.css";

export function Button({ children, className = "", loading, loadingText = "Processing...", ...props }) {
  return (
    <button
      {...props}
      disabled={loading || props.disabled}
      aria-busy={loading || undefined}
      className={`${styles.button} ${className}`}
    >
      {loading ? loadingText : children}
    </button>
  );
}
