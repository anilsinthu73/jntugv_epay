import React from "react";
import styles from "../styles/components/Button.module.css";

export function Button({ children, className = "", loading, ...props }) {
  return (
    <button
      {...props}
      disabled={loading || props.disabled}
      className={`${styles.button} ${className}`}
    >
      {loading ? "Processing..." : children}
    </button>
  );
}
