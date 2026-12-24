import { type InputHTMLAttributes, useId } from "react";
import styles from "./text-field.module.css";

/** A text field with its name written above it (`.field` in ui.css). */
export function TextField({ label, ...input }: { label: string } & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return (
    <div className={styles.labelled}>
      <label htmlFor={id}>{label}</label>
      <span className="field">
        <input id={id} {...input} />
      </span>
    </div>
  );
}
