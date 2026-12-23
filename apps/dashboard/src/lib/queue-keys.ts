import type { Track } from "@narze/shared";

/** Stable keys: v5 used positions, so every edit re-keyed every row. A repeated track gets #2, #3… */
export function keysOf(queue: Track[]): string[] {
  const seen = new Map<string, number>();
  return queue.map((t) => {
    const n = (seen.get(t.uri) ?? 0) + 1;
    seen.set(t.uri, n);
    return `${t.uri}#${n}`;
  });
}
