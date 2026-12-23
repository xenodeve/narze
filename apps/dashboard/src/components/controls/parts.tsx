"use client";

import type { PlayerAction, PlayerState } from "@narze/shared";
import { useEffect, useRef, useState } from "react";
import type { ControlAck } from "@/lib/control";
import styles from "./controls.module.css";

/** v5 sent volume after the slider rested this long (spec, dashboard volume). */
const VOLUME_DEBOUNCE_MS = 300;

interface ButtonProps {
  onClick: () => void;
  disabled?: boolean;
  className?: string;
}

const join = (own: string | undefined, extra: string | undefined) => (extra ? `${own} ${extra}` : own);

export function PauseButton({ paused, onClick, disabled, className }: ButtonProps & { paused: boolean }) {
  return (
    <button
      type="button"
      className={join(styles.primary, className)}
      onClick={onClick}
      disabled={disabled}
      aria-label={paused ? "เล่นต่อ" : "พัก"}
      aria-pressed={!paused}
      data-testid="toggle-pause"
    >
      {paused ? (
        <svg aria-hidden="true" viewBox="0 0 16 16" width="18" height="18">
          <path d="M5 3l8 5-8 5z" fill="currentColor" />
        </svg>
      ) : (
        <svg aria-hidden="true" viewBox="0 0 16 16" width="18" height="18">
          <path d="M4.5 3h2.5v10H4.5zM9 3h2.5v10H9z" fill="currentColor" />
        </svg>
      )}
    </button>
  );
}

export function SkipButton({ onClick, disabled, className }: ButtonProps) {
  return (
    <button
      type="button"
      className={join(styles.icon, className)}
      onClick={onClick}
      disabled={disabled}
      aria-label="ข้าม"
      title="ข้าม"
    >
      <svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16">
        <path d="M12 3v10M3 3.5 10 8l-7 4.5z" fill="currentColor" />
      </svg>
    </button>
  );
}

/** Beside the reason a user cannot control playback (v5's cue). */
export function LockIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14">
      <path
        d="M4.5 7V5a3.5 3.5 0 0 1 7 0v2M3.5 7h9v6.5h-9z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** The volume slider; it follows the server unless the user is dragging, and goes back when refused. */
export function Volume({
  state,
  run,
  disabled,
  className,
}: {
  state: PlayerState | null;
  run: (command: PlayerAction, revert?: () => void) => Promise<ControlAck>;
  disabled?: boolean;
  className?: string;
}) {
  const serverVolume = Math.min(state?.volume ?? 15, 100);
  const [volume, setVolume] = useState(serverVolume);
  /** The volume when a drag began: what a refused change goes back to. Null when not dragging. */
  const dragStart = useRef<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    if (dragStart.current === null) setVolume(serverVolume);
  }, [serverVolume]);

  const send = (value: number, before: number) => {
    clearTimeout(timer.current);
    void run({ action: "volume", volume: value }, () => setVolume(before));
  };
  // While dragging, nothing is sent: one command on release. Keys and clicks are debounced 300 ms.
  const onVolume = (value: number) => {
    setVolume(value);
    if (dragStart.current !== null) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => send(value, serverVolume), VOLUME_DEBOUNCE_MS);
  };
  const endDrag = () => {
    const before = dragStart.current;
    if (before === null) return;
    dragStart.current = null;
    send(volume, before);
  };

  return (
    <label className={join(styles.volume, className)}>
      <span className="sr-only">ความดัง</span>
      <input
        type="range"
        min={0}
        max={100}
        value={volume}
        disabled={disabled}
        onPointerDown={() => {
          dragStart.current = volume;
        }}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onChange={(e) => onVolume(Number(e.currentTarget.value))}
        data-testid="volume"
      />
      <span className={`num ${styles.volumeValue}`}>{volume}</span>
    </label>
  );
}
