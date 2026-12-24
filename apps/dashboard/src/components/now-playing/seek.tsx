"use client";

import type { PlayerState } from "@narze/shared";
import { progressAt } from "@narze/shared/progress";
import { useEffect, useRef } from "react";
import type { ControlAck } from "@/lib/control";
import { formatTime } from "@/lib/format";
import { axisOf } from "@/lib/swipe";
import styles from "./seek.module.css";

const NEVER = Number.NEGATIVE_INFINITY;
/** A seek the server never tells of again is not shown for longer than this. */
const HOLD_MS = 5000;
/** Nor for longer than this once the Bot has done it: two seeks can be too close together to tell apart. */
const DONE_MS = 1000;
/** The same `lastSeekAt` reads a few ms off in every event (use-player.ts): it takes more to be another seek. */
const SAME_SEEK_MS = 250;
/** Keys that move a slider. */
const STEPS = /^(Arrow|Page|Home$|End$)/;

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

/** Written in every frame, so only what changed: each new text node is a layout. */
function put(el: Element | null, name: string, value: string): void {
  if (el && el.getAttribute(name) !== value) el.setAttribute(name, value);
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
    put(bar.current, "aria-valuenow", String(Math.round(ms / 1000)));
  });
  return (
    <div ref={bar} className={styles.hair} {...progressbar(state, duration)}>
      <i ref={fill} />
    </div>
  );
}

/** A seek on its way: where to, and what to go back to if it is refused. */
interface Sent {
  to: number;
  before: number;
  /** The last seek the server knew of then. */
  since: number;
  /** The Bot has done it. An earlier seek can be told of first, and is not the end of this one. */
  done?: boolean;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * The seek bar over its two times. Without `onSeek` it is the same bar, to read only. What was let go stays
 * there until the server says the song is there, or that it will not go (DESIGN.md §7).
 */
export function Seek({ state, onSeek }: { state: PlayerState; onSeek?: (positionMs: number) => Promise<ControlAck> }) {
  const elapsed = useRef<HTMLSpanElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const drag = useRef<AbortController>(undefined);
  const sent = useRef<Sent | null>(null);
  const lastSeekAt = state.lastSeekAt ?? NEVER;
  const known = useRef(lastSeekAt);
  known.current = lastSeekAt;
  /** Whether the bar follows a finger; one may be on it that turned out to be a swipe. */
  const dragging = useRef(false);
  // Another song's bar is another one of these: a drag never carries over to it.
  useEffect(
    () => () => {
      drag.current?.abort();
      clearTimeout(sent.current?.timer);
      sent.current = null;
    },
    [],
  );

  const { shown, held, redraw, duration } = usePosition(state, (ms, of) => {
    // One decimal is under half a pixel here, and repaints the bar a few times a second, not sixty.
    const part = `${(of > 0 ? (ms / of) * 100 : 0).toFixed(1)}%`;
    const track = input.current ?? bar.current;
    if (track && track.style.getPropertyValue("--p") !== part) track.style.setProperty("--p", part);
    const time = formatTime(ms);
    if (elapsed.current && elapsed.current.textContent !== time) elapsed.current.textContent = time;
    // One control per job (axe nested-interactive, #114): a seekable track is the slider, which
    // follows playback; otherwise the bar is a read-only progressbar.
    const seconds = Math.round(ms / 1000);
    if (!input.current) put(bar.current, "aria-valuenow", String(seconds));
    else if (!dragging.current) {
      const value = String(seconds * 1000);
      if (input.current.value !== value) input.current.value = value;
      put(input.current, "aria-valuetext", time);
    }
  });

  /** Back to the clock, which a seek that came to nothing asks from where it was `before`. */
  const letGo = (one: Sent, before?: number) => {
    if (sent.current !== one) return;
    clearTimeout(one.timer);
    sent.current = null;
    // Not from under a finger.
    if (dragging.current) return;
    held.current = null;
    if (before !== undefined) shown.current = before;
    redraw.current();
  };
  const settle = () => {
    const one = sent.current;
    if (one?.done && known.current > one.since + SAME_SEEK_MS) letGo(one);
  };
  const hold = (to: number, before = shown.current): Sent => {
    const earlier = sent.current;
    clearTimeout(earlier?.timer);
    const one: Sent = {
      to,
      before: earlier?.before ?? before,
      since: known.current,
      timer: setTimeout(() => letGo(one, one.before), HOLD_MS),
    };
    sent.current = one;
    held.current = to;
    redraw.current();
    return one;
  };
  const seek = async (to: number, before?: number) => {
    const one = hold(to, before);
    const ack = await onSeek?.(to);
    if (!ack?.ok) return letGo(one, one.before);
    if (sent.current !== one) return;
    one.done = true;
    clearTimeout(one.timer);
    one.timer = setTimeout(() => letGo(one), DONE_MS);
    settle();
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: news of a seek
  useEffect(settle, [lastSeekAt]);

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
    dragging.current = true;
    held.current = Number(slider.value);
    redraw.current();
    const giveUp = () => {
      dragging.current = false;
      held.current = sent.current?.to ?? null;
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
      if (axis === "y") return;
      if (e.type === "pointercancel") return giveUp();
      dragging.current = false;
      void seek(Number(slider.value), before);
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
            const to = Number(e.currentTarget.value);
            if (dragging.current) held.current = to;
            // A key: the next frame would put the song's own place back before the key is let go.
            else if (drag.current?.signal.aborted ?? true) hold(to);
          }}
          onKeyUp={(e) => {
            if (STEPS.test(e.key)) void seek(Number(e.currentTarget.value));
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
