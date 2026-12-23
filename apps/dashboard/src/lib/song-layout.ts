"use client";

import { useSyncExternalStore } from "react";

/**
 * How the song page looks on a wide screen (#199): the song with the Queue beside it, everything side by
 * side, or every server that plays. One choice for this browser, kept across reloads.
 */
export type SongLayout = "sheet" | "split" | "rooms";

const KEY = "narze.songLayout";

let layout: SongLayout | undefined;
const listeners = new Set<() => void>();

function read(): SongLayout {
  if (layout === undefined) {
    let stored: string | null = null;
    try {
      stored = window.localStorage.getItem(KEY);
    } catch {
      // No storage (private mode): remembered until a reload.
    }
    layout = stored === "split" || stored === "rooms" ? stored : "sheet";
  }
  return layout;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setSongLayout(next: SongLayout): void {
  layout = next;
  try {
    window.localStorage.setItem(KEY, next);
  } catch {
    // Kept in memory only.
  }
  for (const listener of listeners) listener();
}

export function useSongLayout(): SongLayout {
  return useSyncExternalStore(subscribe, read, () => "sheet");
}
