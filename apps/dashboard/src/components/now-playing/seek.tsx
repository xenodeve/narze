"use client";

import type { PlayerState } from "@narze/shared";
import { progressAt } from "@narze/shared/progress";
import { useEffect, useRef } from "react";
import { axisOf } from "@/lib/swipe";
import styles from "./seek.module.css";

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
 * The song's position (spec #103), per animation frame and without React renders: `paint` writes it
 * straight to the DOM. While `held` has a position, that one is shown instead of the clock's.
 */
function usePosition(state: PlayerState, paint: (ms: number, duration: number) => void) {
  const shown = useRef(state.positionMs);
  const held = useRef<number | null>(null);
  const redraw = useRef(() => {});
  const painter = useRef(paint);
  painter.current = paint;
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
      shown.current = held.current ?? progressAt(clock, Date.now(), shown.current, lastSeekAt);
      painter.current(shown.current, duration);
      if (!state.paused || held.current !== null) frame = requestAnimationFrame(draw);
    };
    redraw.current = draw;
    draw();
    return () => cancelAnimationFrame(frame);
  }, [state.positionMs, state.syncedAt, state.paused, state.lastSeekAt, duration]);
  return { shown, held, redraw, duration };
}

const progressbar = (state: PlayerState, duration: number) =>
  ({
    role: "progressbar",
    "aria-label": "ความคืบหน้าของเพลง",
    "aria-valuemin": 0,
    "aria-valuemax": Math.round(duration / 1000),
    "aria-valuenow": Math.round(state.positionMs / 1000),
  }) as const;

/** How far the song is as a line, along an edge of whatever holds it. */
export function Hair({ state }: { state: PlayerState }) {
  const bar = useRef<HTMLDivElement>(null);
  const fill = useRef<HTMLElement>(null);
  const { duration } = usePosition(state, (ms, of) => {
    if (fill.current) fill.current.style.transform = `scaleX(${of > 0 ? ms / of : 0})`;
    bar.current?.setAttribute("aria-valuenow", String(Math.round(ms / 1000)));
  });
  return (
    <div ref={bar} className={styles.hair} {...progressbar(state, duration)}>
      <i ref={fill} />
    </div>
  );
}

/** The seek bar over its two times. Without `onSeek` it is the same bar, to read only. */
export function Seek({ state, onSeek }: { state: PlayerState; onSeek?: (positionMs: number) => void }) {
  const elapsed = useRef<HTMLSpanElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const drag = useRef<AbortController>(undefined);
  // Another song's bar is another one of these: a drag never carries over to it.
  useEffect(() => () => drag.current?.abort(), []);

  const { shown, held, redraw, duration } = usePosition(state, (ms, of) => {
    // One decimal is under half a pixel here, and repaints the bar a few times a second, not sixty.
    const part = `${(of > 0 ? (ms / of) * 100 : 0).toFixed(1)}%`;
    const track = input.current ?? bar.current;
    if (track && track.style.getPropertyValue("--p") !== part) track.style.setProperty("--p", part);
    if (elapsed.current) elapsed.current.textContent = formatTime(ms);
    // One control per job (axe nested-interactive, #114): a seekable track is the slider, which
    // follows playback; otherwise the bar is a read-only progressbar.
    if (!input.current) bar.current?.setAttribute("aria-valuenow", String(Math.round(ms / 1000)));
    else if (held.current === null) {
      input.current.value = String(Math.round(ms));
      input.current.setAttribute("aria-valuetext", formatTime(ms));
    }
  });

  /**
   * Follows a drag to wherever the pointer is released, even outside the bar. One that sets off up or
   * down is a swipe that began here (#188), and one the browser takes over is not the user's to
   * finish: both leave the song where it is.
   */
  const startDrag = (slider: HTMLInputElement, start: { pointerId: number; clientX: number; clientY: number }) => {
    const before = shown.current;
    const stop = new AbortController();
    drag.current = stop;
    let axis: ReturnType<typeof axisOf> = null;
    held.current = Number(slider.value);
    redraw.current();
    const giveUp = () => {
      held.current = null;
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
      held.current = null;
      onSeek?.(Number(slider.value));
    };
    window.addEventListener("pointermove", follow, { signal: stop.signal });
    window.addEventListener("pointerup", end, { signal: stop.signal });
    window.addEventListener("pointercancel", end, { signal: stop.signal });
  };

  return (
    <div className={styles.seek}>
      {onSeek && duration > 0 ? (
        <input
          ref={input}
          type="range"
          min={0}
          max={duration}
          step={1000}
          defaultValue={state.positionMs}
          aria-label="เลื่อนไปยังเวลา"
          onPointerDown={(e) => {
            if (e.isPrimary) startDrag(e.currentTarget, e);
          }}
          onChange={(e) => {
            if (held.current !== null) held.current = Number(e.currentTarget.value);
          }}
          onKeyUp={(e) => {
            if (e.key.startsWith("Arrow") || e.key === "Home" || e.key === "End") onSeek(Number(e.currentTarget.value));
          }}
          data-testid="seek"
        />
      ) : (
        <div ref={bar} className={styles.bar} {...progressbar(state, duration)} />
      )}
      <span ref={elapsed} className="num" data-testid="elapsed">
        {formatTime(state.positionMs)}
      </span>
      <span className="num">{formatTime(duration)}</span>
    </div>
  );
}
