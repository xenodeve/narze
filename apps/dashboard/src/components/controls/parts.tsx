"use client";

import { RefreshIcon, RepeatIcon, RepeatOne01Icon, ShuffleIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { PlayerAction, PlayerState } from "@narze/shared";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { type ControlAck, REASON_TH } from "@/lib/control";
import { axisOf } from "@/lib/swipe";
import type { Permission } from "@/lib/use-player";
import styles from "./controls.module.css";

/** v5 sent volume after the slider rested this long (spec, dashboard volume). */
export const VOLUME_DEBOUNCE_MS = 300;

interface ButtonProps {
  onClick: () => void;
  disabled?: boolean;
  className?: string;
  /** Beside the icon: the button's name in words, on the phone's remote (#198). */
  children?: ReactNode;
}

const join = (own: string | undefined, extra: string | undefined) => (extra ? `${own} ${extra}` : own);

export function PauseButton({ paused, onClick, disabled, className, children }: ButtonProps & { paused: boolean }) {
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
      {children}
    </button>
  );
}

export function SkipButton({ onClick, disabled, className, children }: ButtonProps) {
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
      {children}
    </button>
  );
}

/** ↺, not |◀: it restarts this track; there is no previous one (spec #107). */
export function RestartButton({ onClick, disabled, className }: ButtonProps) {
  return (
    <button
      type="button"
      className={join(styles.icon, className)}
      onClick={onClick}
      disabled={disabled}
      aria-label="เริ่มเพลงนี้ใหม่"
      title="เริ่มเพลงนี้ใหม่"
    >
      <HugeiconsIcon icon={RefreshIcon} size={20} strokeWidth={1.75} aria-hidden="true" />
    </button>
  );
}

interface QueueButtonProps {
  state: PlayerState | null;
  run: (command: PlayerAction) => Promise<ControlAck>;
  disabled?: boolean;
  className?: string;
}

export function ShuffleButton({ state, run, disabled, className }: QueueButtonProps) {
  const short = (state?.queue.length ?? 0) < 2;
  return (
    <button
      type="button"
      className={join(styles.icon, className)}
      onClick={() => void run({ action: "shuffle" })}
      disabled={disabled || short}
      aria-label="สลับคิว"
      title={short ? "สลับได้เมื่อคิวมีอย่างน้อย 2 เพลง" : "สลับลำดับคิว"}
    >
      <HugeiconsIcon icon={ShuffleIcon} size={20} strokeWidth={1.75} aria-hidden="true" />
    </button>
  );
}

const LOOP_LABEL = { off: "วนซ้ำ: ปิด", track: "วนซ้ำ: เพลงนี้", queue: "วนซ้ำ: ทั้งคิว" } as const;

export function LoopButton({ state, run, disabled, className }: QueueButtonProps) {
  const loop = state?.loop ?? "off";
  return (
    <button
      type="button"
      className={join(styles.icon, className)}
      onClick={() => void run({ action: "loop", mode: null })}
      disabled={disabled}
      aria-pressed={loop !== "off"}
      aria-label={LOOP_LABEL[loop]}
      title={LOOP_LABEL[loop]}
    >
      <HugeiconsIcon
        icon={loop === "track" ? RepeatOne01Icon : RepeatIcon}
        size={20}
        strokeWidth={1.75}
        aria-hidden="true"
      />
    </button>
  );
}

/** Why this user cannot control playback, beside a lock (v5's cue). `small` is for under a song's title. */
export function LockReason({
  permission,
  small,
  className,
  testId,
}: {
  permission: Permission;
  small?: boolean;
  className?: string;
  testId?: string;
}) {
  return (
    <p role="status" className={join(styles.lock, className)} data-small={small || undefined} data-testid={testId}>
      <svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14" className={styles.lockIcon}>
        <path
          d="M4.5 7V5a3.5 3.5 0 0 1 7 0v2M3.5 7h9v6.5h-9z"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
      </svg>
      <span>{REASON_TH[permission.reason] ?? permission.reason}</span>
    </p>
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
  /**
   * A drag, null when there is none: where it began, the volume then (what a refused change goes back
   * to), and its way. One that sets off up or down is a swipe that began here, not a new volume (#188).
   */
  const drag = useRef<{ x: number; y: number; before: number; axis: ReturnType<typeof axisOf> } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    if (drag.current === null) setVolume(serverVolume);
  }, [serverVolume]);

  const send = (value: number, before: number) => {
    clearTimeout(timer.current);
    void run({ action: "volume", volume: value }, () => setVolume(before));
  };
  // While dragging, nothing is sent: one command on release. Keys and clicks are debounced 300 ms.
  const onVolume = (value: number) => {
    if (drag.current?.axis === "y") return;
    setVolume(value);
    if (drag.current) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => send(value, serverVolume), VOLUME_DEBOUNCE_MS);
  };
  const endDrag = (cancelled: boolean) => {
    const ended = drag.current;
    if (!ended) return;
    drag.current = null;
    if (cancelled || ended.axis === "y") setVolume(ended.before);
    else send(volume, ended.before);
  };

  return (
    <label className={join(styles.volume, className)}>
      <svg aria-hidden="true" viewBox="0 0 16 16" width="18" height="18" className={styles.speaker}>
        <path
          d="M2.5 6v4h2.6L8.5 13V3L5.1 6zM11 5.8a3 3 0 0 1 0 4.4M12.9 3.9a5.7 5.7 0 0 1 0 8.2"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span className="sr-only">ความดัง</span>
      <input
        type="range"
        min={0}
        max={100}
        value={volume}
        disabled={disabled}
        onPointerDown={(e) => {
          if (e.isPrimary) drag.current = { x: e.clientX, y: e.clientY, before: volume, axis: null };
        }}
        onPointerMove={(e) => {
          const moving = drag.current;
          if (!moving || moving.axis || !e.isPrimary) return;
          moving.axis = axisOf(e.clientX - moving.x, e.clientY - moving.y);
          if (moving.axis === "y") setVolume(moving.before);
        }}
        onPointerUp={() => endDrag(false)}
        onPointerCancel={() => endDrag(true)}
        onChange={(e) => onVolume(Number(e.currentTarget.value))}
        data-testid="volume"
      />
      <span className={`num ${styles.volumeValue}`}>{volume}</span>
    </label>
  );
}
