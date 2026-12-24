import { HugeiconsIcon } from "@hugeicons/react";
import type { ComponentProps } from "react";

export type IconShape = ComponentProps<typeof HugeiconsIcon>["icon"];

/**
 * One icon, drawn the same everywhere: 1.75 stroke, 20px unless it says otherwise. `fill` is for play, pause,
 * skip and a liked heart; one that can be either, as the heart, says `false` for the other, and fades.
 */
export function Icon({ icon, size = 20, fill }: { icon: IconShape; size?: number; fill?: boolean }) {
  return (
    <span className="ico" data-fill={fill} aria-hidden="true">
      <HugeiconsIcon icon={icon} size={size} strokeWidth={1.75} />
    </span>
  );
}

/** Two icons in one place, one of them shown: `b` once `second`. */
export function IconPair({
  a,
  b,
  second,
  size = 20,
  fill,
}: {
  a: IconShape;
  b: IconShape;
  second: boolean;
  size?: number;
  fill?: boolean;
}) {
  return (
    <span className="ico pair" data-fill={fill} data-second={second} aria-hidden="true">
      <HugeiconsIcon icon={a} size={size} strokeWidth={1.75} />
      <HugeiconsIcon icon={b} size={size} strokeWidth={1.75} />
    </span>
  );
}

interface IconButtonProps extends Omit<ComponentProps<"button">, "children" | "type"> {
  icon: IconShape;
  /** Another icon for the same button, shown in its place when `on`. */
  other?: { icon: IconShape; on: boolean };
  /** Its name for everyone: said, and shown on hover (`title` says something else on hover). */
  label: string;
  size?: number;
  fill?: boolean;
  /** A thin ring around it, for the one that adds a song. */
  line?: boolean;
}

/** A 44px round button that is only its icon. `aria-pressed` turns it to the accent. */
export function IconButton({ icon, other, label, size, fill, line, className = "", ...rest }: IconButtonProps) {
  return (
    <button
      type="button"
      title={label}
      {...rest}
      className={`ib ${line ? "line" : ""} ${className}`}
      aria-label={label}
    >
      {other ? (
        <IconPair a={icon} b={other.icon} second={other.on} size={size} fill={fill} />
      ) : (
        <Icon icon={icon} size={size} fill={fill} />
      )}
    </button>
  );
}
