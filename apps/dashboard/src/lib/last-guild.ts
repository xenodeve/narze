"use client";

import type { GuildSummary } from "@narze/shared";
import { useSyncExternalStore } from "react";
import { useGuilds } from "./use-guilds";

/** localStorage key of the Guild the user last opened (spec #78, #105); home offers the way back (#176). */
export const SELECTED_GUILD_KEY = "narze.lastGuild";

function subscribe(listener: () => void): () => void {
  window.addEventListener("storage", listener);
  return () => window.removeEventListener("storage", listener);
}

function read(): string | null {
  try {
    return window.localStorage.getItem(SELECTED_GUILD_KEY);
  } catch {
    // Storage may be unavailable (private mode): there is no last server, nothing breaks.
    return null;
  }
}

/**
 * The server opened last, once the server list is known. Null when there is none, or when it is not
 * one of the user's: the key is written before anyone checks membership.
 */
export function useLastGuild(userId: string): GuildSummary | null {
  const id = useSyncExternalStore(subscribe, read, () => null);
  const view = useGuilds(userId);
  return view.status === "ready" ? (view.guilds.find((g) => g.id === id) ?? null) : null;
}
