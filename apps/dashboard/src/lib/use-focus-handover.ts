"use client";

import { type RefObject, useLayoutEffect } from "react";

/**
 * Keyboard focus is not lost with the element that had it (#189): when `root` leaves the page while
 * focus is inside, as the controls do after the last song is skipped, focus goes to `to` (a selector),
 * or to the page's content.
 */
export function useFocusHandover(root: RefObject<HTMLElement | null>, to = "main"): void {
  useLayoutEffect(() => {
    const el = root.current;
    return () => {
      // Runs before React removes it, so what has focus can still be asked.
      if (!el?.contains(document.activeElement)) return;
      setTimeout(() => {
        if (document.activeElement !== document.body) return;
        const next = document.querySelector<HTMLElement>(to) ?? document.querySelector<HTMLElement>("main");
        next?.focus({ preventScroll: true });
      });
    };
  }, [root, to]);
}
