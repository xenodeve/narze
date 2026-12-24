import { EASE } from "@/lib/slide";

/** A slide begun by a button. One that a finger lets go is as long as the way that is left. */
export const GLIDE_MS = 420;
const SHORTEST_MS = 160;
/** A drag counts past this many px; a quick one (px per ms) sooner. */
const FAR = 90;
const FLICK = 24;
const FAST = 0.5;
/** How it is let go is how it moved at the very end. */
const LAST_MS = 80;
/** `--ease` sets off this many times faster than it goes on average. */
const SETS_OFF = 4.35;

/** How far down from its place an element is on the screen now. */
export const yOf = (el: Element) => new DOMMatrix(getComputedStyle(el).transform).m42;

/** A finger's way so far: when, and how far down from where it began. */
export type Way = Array<[at: number, y: number]>;

/** Where a finger that lets go sends what it holds: 1 down, -1 up, 0 back to where it was. */
export function letGo(way: Way, at: number): { to: number; speed: number } {
  const y = way.at(-1)?.[1] ?? 0;
  const [since, before] = way.find(([then]) => at - then <= LAST_MS) ?? [at, y];
  const speed = (y - before) / Math.max(1, at - since);
  const quick = Math.abs(speed) > FAST && Math.abs(y) > FLICK;
  return { to: Math.sign(quick ? speed : Math.abs(y) > FAR ? y : 0), speed };
}

/** How long the `left` px of `travel` take: a short way is quick, and a flick goes on at its own speed. */
export function msFor(left: number, travel: number, speed: number): number {
  const ms = SHORTEST_MS + (GLIDE_MS - SHORTEST_MS) * Math.min(1, left / travel);
  const flicked = Math.abs(speed) > FAST ? (SETS_OFF * left) / Math.abs(speed) : ms;
  return Math.max(SHORTEST_MS, Math.min(ms, flicked));
}

interface Parts {
  sheet: HTMLElement | null;
  bar: HTMLElement | null | undefined;
}

/**
 * Puts the player at `k`, 0 open to 1 folded into the bar `travel` px down: at once under a finger, in `ms` when it
 * is let go. Written on the few parts that move, so nothing inside them is styled again. The bar shows once the
 * player is almost down on it.
 */
export function place({ sheet, bar }: Parts, k: number, travel: number, ms = 0): void {
  const [fade, wait] = k === 1 ? [ms * 0.3, ms * 0.24] : [80, 0];
  const put = (el: HTMLElement | null | undefined, opacity: number, transform = "") => {
    if (!el) return;
    el.style.transition = ms ? `transform ${ms}ms ${EASE}, opacity ${fade}ms ${EASE} ${wait}ms` : "none";
    el.style.opacity = String(opacity);
    el.style.transform = transform;
  };
  put(sheet, Math.min(1, (1 - k) * 4), `translateY(${k * travel}px)`);
  put(bar, Math.max(0, (k - 0.75) * 4));
}

/** Off the screen, once the music ended. The bar goes by its own stylesheet. */
export function leave({ sheet, bar }: Parts): void {
  bar?.removeAttribute("style");
  if (!sheet) return;
  sheet.style.transition = `transform 320ms ${EASE}`;
  sheet.style.transform = "translateY(100%)";
}

/** At rest nothing is written on them: the stylesheet says where they are. */
export function rest({ sheet, bar }: Parts): void {
  for (const el of [sheet, bar]) el?.removeAttribute("style");
}
