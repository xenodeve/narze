import type { ReactNode } from "react";

/** One of a few, as pills (`.tabs` in ui.css). */
export function Tabs<T extends string>({
  label,
  value,
  onChange,
  items,
  className = "",
}: {
  /** What is chosen between, for assistive technology. */
  label: string;
  value: T;
  onChange: (value: T) => void;
  items: ReadonlyArray<{ value: T; label: ReactNode; title?: string; disabled?: boolean }>;
  className?: string;
}) {
  return (
    <div role="tablist" aria-label={label} className={`tabs ${className}`}>
      {items.map((item) => (
        <button
          key={item.value}
          type="button"
          role="tab"
          aria-selected={item.value === value}
          title={item.title}
          disabled={item.disabled}
          onClick={() => onChange(item.value)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
