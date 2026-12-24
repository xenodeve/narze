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

type El = HTMLElement | null | undefined;
interface Parts {
  sheet: El;
  bar: El;
  /** The player's top row, which the picture passes. */
  head: El;
  /** The song's picture in the player, where it travels, and in the bar. */
  cover: El;
  small: El;
}

/** The way of the player's picture to its place in the bar. */
export interface Trip {
  x: number;
  y: number;
  scale: number;
}

/** Read once, as a slide begins: both pictures measured from the sheet each is in, wherever those are now. */
export function tripOf({ sheet, bar, cover, small }: Parts): Trip | null {
  if (!sheet || !bar || !cover || !small) return null;
  cover.style.transform = "";
  const [a, b] = [sheet.getBoundingClientRect(), bar.getBoundingClientRect()];
  const [from, to] = [cover.getBoundingClientRect(), small.getBoundingClientRect()];
  return {
    x: to.left - b.left - from.left + a.left,
    y: to.top - b.top - from.top + a.top,
    scale: to.width / from.width,
  };
}

/**
 * Puts the player at `k`, 0 open to 1 folded into the bar `travel` px down: at once under a finger, in `ms` when it
 * is let go. Written on the few parts that move, so nothing inside them is styled again. The bar shows once the
 * player is almost down on it.
 */
export function place({ sheet, bar, head, cover }: Parts, k: number, travel: number, trip: Trip | null, ms = 0): void {
  const down = k === 1;
  const put = (el: El, style: Partial<CSSStyleDeclaration>, fade = 0, wait = 0) => {
    if (!el) return;
    const transition = ms ? `transform ${ms}ms ${EASE}, opacity ${fade}ms ${EASE} ${wait}ms` : "none";
    Object.assign(el.style, { transition, ...style });
  };
  const [fade, wait] = down ? [ms * 0.3, ms * 0.24] : [80, 0];
  put(sheet, { opacity: `${Math.min(1, (1 - k) * 4)}`, transform: `translateY(${k * travel}px)` }, fade, wait);
  put(bar, { opacity: `${Math.max(0, (k - 0.75) * 4)}` }, fade, wait);
  if (!trip) return;
  const { x, y, scale } = trip;
  const transform = `translate(${k * x}px, ${k * y}px) scale(${1 - k * (1 - scale)})`;
  put(cover, { transform, transformOrigin: "0 0", willChange: "transform" });
  put(head, { opacity: `${Math.max(0, 1 - k * 2)}` }, ms * 0.24, down ? 0 : ms * 0.12);
}

/** Off the screen, once the music ended. The bar goes by its own stylesheet. */
export function leave({ sheet, bar }: Parts): void {
  bar?.removeAttribute("style");
  if (!sheet) return;
  sheet.style.transition = `transform 320ms ${EASE}`;
  sheet.style.transform = "translateY(100%)";
}

/** At rest nothing is written on them: the stylesheet says where they are. */
export function rest({ sheet, bar, head, cover }: Parts): void {
  for (const el of [sheet, bar, head, cover]) el?.removeAttribute("style");
}
