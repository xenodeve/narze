"use client";

import { useSyncExternalStore } from "react";

/** Whether the song page of a wide screen hides its Queue (#189). One choice for this browser, kept across reloads. */
const KEY = "narze.queueHidden";

let hidden: boolean | undefined;
const listeners = new Set<() => void>();

function read(): boolean {
  if (hidden === undefined) {
    try {
      hidden = window.localStorage.getItem(KEY) === "1";
    } catch {
      // No storage (private mode): remembered until a reload.
      hidden = false;
    }
  }
  return hidden;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setQueueHidden(next: boolean): void {
  hidden = next;
  try {
    window.localStorage.setItem(KEY, next ? "1" : "0");
  } catch {
    // Kept in memory only.
  }
  for (const listener of listeners) listener();
}

export function useQueueHidden(): boolean {
  return useSyncExternalStore(subscribe, read, () => false);
}
