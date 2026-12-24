"use client";

import { type RefObject, useLayoutEffect, useRef } from "react";
import { driftOf, play } from "./slide";

/**
 * Rows of a list that changed place glide there, and a new one enters (DESIGN.md §7). `keys` are the
 * `data-key` of the rows inside `box`, in order; nothing is measured until they change. Not for the app
 * shell or the song page, whose Queue has motion/react (#140).
 */
export function useGlide(box: RefObject<HTMLElement | null>, keys: readonly string[]): void {
  const places = useRef(new Map<string, number>());
  const list = keys.join("\n");
  // biome-ignore lint/correctness/useExhaustiveDependencies: `list` is what the rows are drawn from
  useLayoutEffect(() => {
    const was = places.current;
    const rows = [...(box.current?.querySelectorAll<HTMLElement>("[data-key]") ?? [])].map((el) => {
      const { top, bottom } = el.getBoundingClientRect();
      return { el, key: el.dataset.key ?? "", top: el.offsetTop, seen: bottom > 0 && top < window.innerHeight };
    });
    places.current = new Map(rows.map((row) => [row.key, row.top]));
    // The first songs of a list are not news.
    if (was.size === 0) return;
    // Every place is read before the first row moves.
    const moves = rows.map((row) => {
      const before = was.get(row.key);
      return before === undefined ? null : before - row.top + driftOf(row.el);
    });
    for (const [i, { el, seen }] of rows.entries()) {
      const by = moves[i];
      if (!seen) continue;
      if (by === null) play(el, { opacity: 0, transform: "translateY(-6px)" }, 360);
      else if (by) play(el, { transform: `translateY(${by}px)` });
    }
  }, [box, list]);
}
