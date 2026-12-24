"use client";

import { type RefObject, useLayoutEffect, useRef } from "react";
import { play } from "./slide";

interface Fade {
  from: Keyframe;
  ms: number;
}
export const ENTER: Fade = { from: { opacity: 0 }, ms: 160 };
/** The words of a song: a large title also comes into focus. */
export const SWAP: Fade = { from: { opacity: 0, filter: "blur(6px)" }, ms: 280 };
export const SWAP_SMALL: Fade = { from: { opacity: 0 }, ms: 280 };

/**
 * Fades in what the ref is on, once each time `value` changes: never on load, nor when a parent that was
 * hidden is shown again, which is when a CSS animation would play. Without a `key`, so focus stays.
 */
export function useFade<T extends HTMLElement>(value: unknown, how: Fade = ENTER): RefObject<T | null> {
  const box = useRef<T>(null);
  const last = useRef(value);
  useLayoutEffect(() => {
    if (last.current === value) return;
    last.current = value;
    if (box.current) play(box.current, how.from, how.ms);
  }, [value, how]);
  return box;
}
