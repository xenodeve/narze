"use client";

import type { GuildSummary } from "@narze/shared";
import { useSyncExternalStore } from "react";
import { useGuilds } from "./use-guilds";

/**
 * The Current Guild (#186): the one server every page of this tab acts on. Kept in sessionStorage,
 * so two tabs on two servers never control each other's, a reload included. A new tab starts from
 * the server used last in this browser, and keeps it whatever other tabs do next.
 */
const TAB_KEY = "narze.currentGuild";
const LAST_KEY = "narze.lastGuild";

// Storage may be unavailable (private mode): the tab then remembers until it is reloaded.
function load(area: "sessionStorage" | "localStorage", key: string): string | null {
  try {
    return window[area].getItem(key);
  } catch {
    return null;
  }
}

function save(area: "sessionStorage" | "localStorage", key: string, id: string): void {
  try {
    window[area].setItem(key, id);
  } catch {
    // Kept in memory only.
  }
}

/** The remembered id, not checked against the user's servers; undefined until first read. */
let remembered: string | null | undefined;
const listeners = new Set<() => void>();

function read(): string | null {
  if (remembered === undefined) {
    remembered = load("sessionStorage", TAB_KEY);
    if (!remembered) {
      remembered = load("localStorage", LAST_KEY);
      // Pinned to this tab at once: another tab moving on must not move this one on its next reload.
      if (remembered) save("sessionStorage", TAB_KEY, remembered);
    }
  }
  return remembered;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Makes `guildId` this tab's Current Guild, and the one new tabs start from. */
export function setCurrentGuild(guildId: string): void {
  save("sessionStorage", TAB_KEY, guildId);
  save("localStorage", LAST_KEY, guildId);
  if (remembered === guildId) return;
  remembered = guildId;
  for (const listener of listeners) listener();
}

export type CurrentGuildView =
  /** The user's servers are not known (yet), so no remembered server can be trusted. */
  | { status: "loading" }
  | { status: "failed" }
  /** `guild` is null when none was chosen, or the user is no longer in the remembered one. */
  | { status: "ready"; guild: GuildSummary | null };

/** This tab's Current Guild for the signed-in user, live. `userId` is empty while nobody is known. */
export function useCurrentGuild(userId: string): CurrentGuildView {
  const id = useSyncExternalStore(subscribe, read, () => null);
  const view = useGuilds(userId);
  if (view.status !== "ready") return view;
  return { status: "ready", guild: view.guilds.find((g) => g.id === id) ?? null };
}
