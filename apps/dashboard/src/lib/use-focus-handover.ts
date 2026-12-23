"use client";

import { type RefObject, useLayoutEffect, useRef } from "react";

/**
 * Keyboard focus is not lost with the element that had it (#189): when `root` leaves the page while
 * focus is inside, as the controls do after the last song is skipped, focus goes to the page's content,
 * or to what `heir` names, asked while `root` is still in its place.
 */
export function useFocusHandover(
  root: RefObject<HTMLElement | null>,
  heir?: (leaving: HTMLElement) => HTMLElement | null | undefined,
): void {
  const next = useRef(heir);
  next.current = heir;
  useLayoutEffect(() => {
    const el = root.current;
    return () => {
      // Runs before React removes it, so what has focus can still be asked.
      if (!el?.contains(document.activeElement)) return;
      const target = next.current?.(el);
      setTimeout(() => {
        if (document.activeElement !== document.body) return;
        (target?.isConnected ? target : document.querySelector<HTMLElement>("main"))?.focus({ preventScroll: true });
      });
    };
  }, [root]);
}
