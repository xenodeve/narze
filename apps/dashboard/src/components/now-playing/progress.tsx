"use client";

import type { PlayerState } from "@narze/shared";
import { progressAt } from "@narze/shared/progress";
import { useEffect, useRef } from "react";
import { axisOf } from "@/lib/swipe";
import styles from "./now-playing.module.css";

const NEVER = Number.NEGATIVE_INFINITY;

export function formatTime(ms: number): string {
  const total = Math.floor(Math.max(0, ms) / 1000);
  const minutes = Math.floor(total / 60);
  const seconds = String(total % 60).padStart(2, "0");
  return minutes >= 60
    ? `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}:${seconds}`
    : `${minutes}:${seconds}`;
}

/**
 * Read-only progress (spec #103), drawn per animation frame without React re-renders: the bar's
 * width and the elapsed label are written straight to the DOM from `progressAt`.
 */
export function Progress({
  state,
  onSeek,
  className = "",
}: {
  state: PlayerState;
  onSeek?: (positionMs: number) => void;
  className?: string;
}) {
  const fill = useRef<HTMLDivElement>(null);
  const elapsed = useRef<HTMLSpanElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const seekInput = useRef<HTMLInputElement>(null);
  const shown = useRef(state.positionMs);
  /** While the user drags the seek handle, the bar follows the handle, not the clock. */
  const dragging = useRef<number | null>(null);
  const redraw = useRef(() => {});
  const drag = useRef<AbortController>(undefined);
  // Another song's bar is another one of these: a drag never carries over to it.
  useEffect(() => () => drag.current?.abort(), []);
  const duration = state.current?.durationMs ?? 0;

  useEffect(() => {
    let frame = 0;
    const lastSeekAt = state.lastSeekAt ?? NEVER;
    const clock = {
      positionMs: state.positionMs,
      syncedAt: state.syncedAt,
      paused: state.paused,
      durationMs: duration,
    };
    const draw = () => {
      cancelAnimationFrame(frame);
      shown.current = dragging.current ?? progressAt(clock, Date.now(), shown.current, lastSeekAt);
      const ratio = duration > 0 ? shown.current / duration : 0;
      if (fill.current) fill.current.style.transform = `scaleX(${ratio})`;
      if (elapsed.current) elapsed.current.textContent = formatTime(shown.current);
      // One control per job (axe nested-interactive, #114): a seekable track is the slider, which
      // follows playback; otherwise the bar is a read-only progressbar.
      if (seekInput.current && dragging.current === null) {
        seekInput.current.value = String(Math.round(shown.current));
        seekInput.current.setAttribute("aria-valuetext", formatTime(shown.current));
      } else if (!seekInput.current) {
        bar.current?.setAttribute("aria-valuenow", String(Math.round(shown.current / 1000)));
      }
      if (!state.paused || dragging.current !== null) frame = requestAnimationFrame(draw);
    };
    redraw.current = draw;
    draw();
    return () => cancelAnimationFrame(frame);
  }, [state.positionMs, state.syncedAt, state.paused, state.lastSeekAt, duration]);

  /**
   * Follows a drag to wherever the pointer is released, even outside the bar. One that sets off up or
   * down is a swipe that began here (#188), and one the browser takes over is not the user's to
   * finish: both leave the song where it is.
   */
  const startDrag = (input: HTMLInputElement, start: { pointerId: number; clientX: number; clientY: number }) => {
    const before = shown.current;
    const stop = new AbortController();
    drag.current = stop;
    let axis: ReturnType<typeof axisOf> = null;
    dragging.current = Number(input.value);
    redraw.current();
    const giveUp = () => {
      dragging.current = null;
      shown.current = before;
      redraw.current();
    };
    const follow = (e: PointerEvent) => {
      if (e.pointerId !== start.pointerId || axis) return;
      axis = axisOf(e.clientX - start.clientX, e.clientY - start.clientY);
      if (axis === "y") giveUp();
    };
    const end = (e: PointerEvent) => {
      if (e.pointerId !== start.pointerId) return;
      stop.abort();
      if (axis === "y" || e.type === "pointercancel") {
        giveUp();
        return;
      }
      dragging.current = null;
      onSeek?.(Number(input.value));
    };
    window.addEventListener("pointermove", follow, { signal: stop.signal });
    window.addEventListener("pointerup", end, { signal: stop.signal });
    window.addEventListener("pointercancel", end, { signal: stop.signal });
  };

  const seekable = Boolean(onSeek) && duration > 0;
  return (
    <div className={`${styles.progress} ${className}`}>
      <div
        ref={bar}
        className={styles.track}
        {...(seekable
          ? {}
          : {
              role: "progressbar",
              "aria-label": "ความคืบหน้าของเพลง",
              "aria-valuemin": 0,
              "aria-valuemax": Math.round(duration / 1000),
              "aria-valuenow": Math.round(state.positionMs / 1000),
            })}
      >
        <div ref={fill} className={styles.fill} />
        {seekable && onSeek ? (
          <input
            ref={seekInput}
            type="range"
            className={styles.seek}
            min={0}
            max={duration}
            step={1000}
            defaultValue={state.positionMs}
            aria-label="เลื่อนไปยังเวลา"
            onPointerDown={(e) => {
              if (e.isPrimary) startDrag(e.currentTarget, e);
            }}
            onChange={(e) => {
              if (dragging.current !== null) dragging.current = Number(e.currentTarget.value);
            }}
            onKeyUp={(e) => {
              if (e.key.startsWith("Arrow") || e.key === "Home" || e.key === "End")
                onSeek(Number(e.currentTarget.value));
            }}
            data-testid="seek"
          />
        ) : null}
      </div>
      <p className={`num ${styles.times}`}>
        <span ref={elapsed} data-testid="elapsed">
          {formatTime(state.positionMs)}
        </span>
        <span>{formatTime(duration)}</span>
      </p>
    </div>
  );
}
