/** How far a pointer moves before it is a drag, not a press. */
const SLOP = 8;

/** Which way a drag that has moved this far is going; null while it may still be a press. */
export function axisOf(dx: number, dy: number): "x" | "y" | null {
  if (Math.hypot(dx, dy) < SLOP) return null;
  return Math.abs(dy) > Math.abs(dx) ? "y" : "x";
}
