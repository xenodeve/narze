"use client";

import { useSyncExternalStore } from "react";

/**
 * One choice for this browser, kept in localStorage and shared by every reader in the tab. `options[0]`
 * is what it is until something is chosen, and what an unknown stored value counts as.
 */
export function browserChoice<T extends string>(key: string, options: readonly [T, ...T[]]) {
  let value: T | undefined;
  const listeners = new Set<() => void>();
  const read = (): T => {
    if (value === undefined) {
      value = options[0];
      try {
        const stored = window.localStorage.getItem(key);
        value = options.find((option) => option === stored) ?? value;
      } catch {
        // No storage (private mode): remembered until a reload.
      }
    }
    return value;
  };
  const write = (next: T): void => {
    value = next;
    try {
      window.localStorage.setItem(key, next);
    } catch {
      // Kept in memory only.
    }
    for (const listener of listeners) listener();
  };
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  return { read, write, subscribe, initial: () => options[0] };
}

export function useBrowserChoice<T extends string>(choice: ReturnType<typeof browserChoice<T>>): T {
  return useSyncExternalStore(choice.subscribe, choice.read, choice.initial);
}
