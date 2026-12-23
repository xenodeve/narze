"use client";

import { Cancel01Icon, Search01Icon } from "@hugeicons/core-free-icons";
import { type ReactNode, useEffect, useId, useRef } from "react";
import { Icon, IconButton } from "@/components/icon";

/** The one search field (`.field` in ui.css). `children` go to its right end, after the button that empties it. */
export function SearchField({
  value,
  onChange,
  label,
  placeholder = label,
  disabled,
  autoFocus,
  className = "",
  children,
}: {
  value: string;
  onChange: (value: string) => void;
  /** Its name for assistive technology. */
  label: string;
  placeholder?: string;
  disabled?: boolean;
  /** Only where searching is what the page is for. It may turn true after the first look. */
  autoFocus?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    // Not from someone who is on the page already.
    if (autoFocus && !document.activeElement?.matches("main *, dialog *")) input.current?.focus();
  }, [autoFocus]);
  return (
    <div className={`field ${className}`}>
      <label className="ico" htmlFor={id}>
        <Icon icon={Search01Icon} />
        <span className="sr-only">{label}</span>
      </label>
      <input
        ref={input}
        id={id}
        type="search"
        enterKeyHint="search"
        autoComplete="off"
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(e) => onChange(e.currentTarget.value)}
      />
      {value ? (
        <IconButton
          icon={Cancel01Icon}
          size={18}
          label="ล้างคำค้น"
          onClick={() => {
            onChange("");
            input.current?.focus();
          }}
        />
      ) : null}
      {children}
    </div>
  );
}
