"use client";

import { type RefObject, useLayoutEffect, useRef } from "react";
import { driftOf } from "./slide";
import { useGlide } from "./use-glide";

/**
 * `useGlide` for a list that scrolls with its page. What comes in at its top while that is out of sight moves
 * nothing for someone reading further down: the page scrolls by as much instead. Done here and not left to the
 * browser (`overflow-anchor`), which would add its scroll to the glide.
 */
export function usePageGlide(box: RefObject<HTMLElement | null>, keys: readonly string[]): void {
  useGlide(box, keys);
  const places = useRef(new Map<string, number>());
  const list = keys.join("\n");
  // biome-ignore lint/correctness/useExhaustiveDependencies: as in `useGlide`
  useLayoutEffect(() => {
    if (!box.current) return;
    box.current.style.setProperty("overflow-anchor", "none");
    const was = places.current;
    const rows = [...box.current.querySelectorAll<HTMLElement>("[data-key]")].map((el) => {
      const [key, top] = [el.dataset.key ?? "", el.offsetTop];
      const before = was.get(key);
      return { el, key, top, by: before === undefined ? null : top - before };
    });
    places.current = new Map(rows.map((row) => [row.key, row.top]));
    const kept = rows.filter((row) => row.by !== null);
    // One that left was pressed here: that is to be seen.
    if (!rows[0] || kept.length < was.size) return;
    if (rows[0].el.getBoundingClientRect().top - driftOf(rows[0].el) >= 0) return;
    // All of them from some row on, by the same: not a row that was given another place.
    const moved = kept.slice(kept.findIndex((row) => row.by));
    const by = moved[0]?.by;
    if (!by || moved.some((row) => row.by !== by)) return;
    for (const { el } of rows) for (const glide of el.getAnimations()) glide.cancel();
    window.scrollBy({ top: by, behavior: "instant" });
  }, [box, list]);
}
