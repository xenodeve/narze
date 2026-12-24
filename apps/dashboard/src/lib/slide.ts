/** `--ease` and `--ease-soft` of tokens.css: a script's animation cannot read them. */
export const EASE = "cubic-bezier(0.23, 1, 0.32, 1)";
export const EASE_SOFT = "cubic-bezier(0.4, 0, 0.2, 1)";

/** The last one started on each element. */
const playing = new WeakMap<Element, Animation>();

const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Moves an element from `from` to how it rests (DESIGN.md §7), in place of what it was still playing.
 * Nothing stays on it afterwards. With reduced motion it is at rest at once.
 */
export function play(el: Element, from: Keyframe, ms = 320, easing = EASE): void {
  playing.get(el)?.cancel();
  playing.delete(el);
  if (still()) return;
  playing.set(el, el.animate([{ ...from, offset: 0 }], { duration: ms, easing }));
}

/** How far down from its place an element still is, on its way there. */
export function driftOf(el: Element): number {
  return playing.get(el)?.playState === "running" ? new DOMMatrix(getComputedStyle(el).transform).m42 : 0;
}

/** Reads where an element is on the screen now; call what it returns after the change, to glide it from there. */
export function lift(el: Element): (ms?: number, easing?: string) => void {
  const from = el.getBoundingClientRect();
  return (ms, easing) => {
    // Its place, not where a glide it is still on has it.
    playing.get(el)?.cancel();
    const to = el.getBoundingClientRect();
    const [x, y] = [from.left - to.left, from.top - to.top];
    if (x || y) play(el, { transform: `translate(${x}px, ${y}px)` }, ms, easing);
  };
}
