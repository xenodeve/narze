"use client";

import { useSyncExternalStore } from "react";

/** The width at which the bottom menu takes over from the left one (app-shell). */
const NARROW = "(max-width: 900px)";

function subscribe(listener: () => void): () => void {
  const query = window.matchMedia(NARROW);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

/** Whether the screen has the desktop layout right now. */
export const isWide = () => !window.matchMedia(NARROW).matches;

/** The same, live; for what should not even load on a phone. */
export function useWide(): boolean {
  return useSyncExternalStore(subscribe, isWide, () => false);
}
