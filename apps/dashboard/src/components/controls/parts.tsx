"use client";

import {
  NextIcon,
  PauseIcon,
  PlayIcon,
  RefreshIcon,
  RepeatIcon,
  RepeatOne01Icon,
  ShuffleIcon,
  SquareLock01Icon,
  VolumeHighIcon,
} from "@hugeicons/core-free-icons";
import type { PlayerAction, PlayerState } from "@narze/shared";
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import { Icon, IconButton } from "@/components/icon";
import { type ControlAck, REASON_TH } from "@/lib/control";
import { axisOf } from "@/lib/swipe";
import type { usePlayback } from "@/lib/use-playback";
import type { Permission } from "@/lib/use-player";
import styles from "./controls.module.css";

/** v5 sent volume after the slider rested this long (spec, dashboard volume). */
export const VOLUME_DEBOUNCE_MS = 300;

interface ButtonProps {
  onClick: () => void;
  disabled?: boolean;
  className?: string;
}

/** Diameter (ui.css) and icon. `xl` is the song page's own. */
const PLAY_ICON = { sm: 20, md: 22, lg: 26, xl: 30 } as const;

export function PauseButton({
  paused,
  onClick,
  disabled,
  className = "",
  size = "md",
  icon = PLAY_ICON[size],
  children,
}: ButtonProps & {
  paused: boolean;
  size?: keyof typeof PLAY_ICON;
  icon?: number;
  /** Beside the icon: the button's name in words, on the phone's remote (#198). */
  children?: ReactNode;
}) {
  return (
    <button
      type="button"
      className={`play ${className}`}
      data-size={size}
      onClick={onClick}
      disabled={disabled}
      aria-label={paused ? "เล่นต่อ" : "พัก"}
      aria-pressed={!paused}
      data-testid="toggle-pause"
    >
      <Icon icon={paused ? PlayIcon : PauseIcon} size={icon} fill />
      {children}
    </button>
  );
}

export function SkipButton({ children, className = "", ...rest }: ButtonProps & { children?: ReactNode }) {
  return children ? (
    <button type="button" className={className} aria-label="ข้าม" {...rest}>
      <Icon icon={NextIcon} fill />
      {children}
    </button>
  ) : (
    <IconButton icon={NextIcon} label="ข้าม" fill className={className} {...rest} />
  );
}

/** ↺, not |◀: it restarts this track; there is no previous one (spec #107). */
export function RestartButton(props: ButtonProps) {
  return <IconButton icon={RefreshIcon} label="เริ่มเพลงนี้ใหม่" {...props} />;
}

interface QueueButtonProps {
  state: PlayerState | null;
  run: (command: PlayerAction) => Promise<ControlAck>;
  disabled?: boolean;
}

export function ShuffleButton({ state, run, disabled }: QueueButtonProps) {
  const short = (state?.queue.length ?? 0) < 2;
  return (
    <IconButton
      icon={ShuffleIcon}
      label="สลับคิว"
      title={short ? "สลับได้เมื่อคิวมีอย่างน้อย 2 เพลง" : "สลับลำดับคิว"}
      onClick={() => void run({ action: "shuffle" })}
      disabled={disabled || short}
    />
  );
}

const LOOP_LABEL = { off: "วนซ้ำ: ปิด", track: "วนซ้ำ: เพลงนี้", queue: "วนซ้ำ: ทั้งคิว" } as const;

export function LoopButton({ state, run, disabled }: QueueButtonProps) {
  const loop = state?.loop ?? "off";
  return (
    <IconButton
      icon={loop === "track" ? RepeatOne01Icon : RepeatIcon}
      label={LOOP_LABEL[loop]}
      onClick={() => void run({ action: "loop", mode: null })}
      disabled={disabled}
      aria-pressed={loop !== "off"}
    />
  );
}

/** Shuffle, restart, pause, skip and loop in one row (#188): the two people reach for are in the middle. */
export function Transport({
  state,
  playback: { paused, run, togglePause },
  size = "lg",
  disabled,
}: {
  state: PlayerState | null;
  playback: ReturnType<typeof usePlayback>;
  size?: "md" | "lg" | "xl";
  disabled?: boolean;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset cannot be a flex row in every browser we support
    <div role="group" aria-label="ควบคุมการเล่น" className={styles.transport}>
      <ShuffleButton state={state} run={run} disabled={disabled} />
      <RestartButton onClick={() => void run({ action: "previous" })} disabled={disabled} />
      <PauseButton
        size={size}
        icon={size === "xl" ? 30 : 26}
        paused={paused}
        onClick={togglePause}
        disabled={disabled}
      />
      <SkipButton onClick={() => void run({ action: "skip" })} disabled={disabled} />
      <LoopButton state={state} run={run} disabled={disabled} />
    </div>
  );
}

/** Why this user cannot control playback, in a quiet box. `small` is one line of small text under a song's title. */
export function LockReason({
  permission,
  small,
  className = "",
  testId,
}: {
  permission: Permission;
  small?: boolean;
  className?: string;
  testId?: string;
}) {
  const { voice, reason } = permission;
  const text = voice ? `เข้าห้องเสียง “${voice}” ก่อน แล้วจะสั่งเพลงได้` : (REASON_TH[reason] ?? reason);
  return (
    <p
      role="status"
      className={`${styles.lock} ${className}`}
      data-small={small || undefined}
      data-testid={testId}
      title={small ? text : undefined}
    >
      <Icon icon={SquareLock01Icon} size={small ? 14 : 18} />
      <span>{text}</span>
    </p>
  );
}

/** The volume slider; it follows the server unless the user is dragging, and goes back when refused. */
export function Volume({
  state,
  run,
  disabled,
}: {
  state: PlayerState | null;
  run: (command: PlayerAction, revert?: () => void) => Promise<ControlAck>;
  disabled?: boolean;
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
    <label className={styles.volume}>
      <Icon icon={VolumeHighIcon} />
      <span className="sr-only">ความดัง</span>
      <input
        type="range"
        min={0}
        max={100}
        value={volume}
        style={{ "--p": `${volume}%` } as CSSProperties}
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
      <span className="num">{volume}</span>
    </label>
  );
}
