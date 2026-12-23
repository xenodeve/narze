"use client";

/**
 * A phone's player opened over another page (#188) gets a history entry of its own, at the same
 * address, so the browser's Back folds it and leaves the page where it was. Next keeps its own state
 * on the entry: a pushState without an address goes straight to the browser.
 */
const KEY = "narzePlayer";

export function hasPlayerEntry(): boolean {
  return Boolean((window.history.state as Record<string, unknown> | null)?.[KEY]);
}

export function pushPlayerEntry(): void {
  if (!hasPlayerEntry()) window.history.pushState({ [KEY]: true }, "");
}

export function dropPlayerEntry(): void {
  if (hasPlayerEntry()) window.history.back();
}
