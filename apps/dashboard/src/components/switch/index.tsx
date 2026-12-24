import styles from "./switch.module.css";

/** On or off. The words around it are its label, and part of what is pressed. */
export function Switch({
  id,
  checked,
  onChange,
  disabled,
}: {
  /** For the label's `htmlFor`. */
  id: string;
  checked: boolean;
  onChange: (on: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <input
      id={id}
      type="checkbox"
      role="switch"
      aria-checked={checked}
      className={styles.switch}
      checked={checked}
      disabled={disabled}
      onChange={(e) => onChange(e.currentTarget.checked)}
    />
  );
}
