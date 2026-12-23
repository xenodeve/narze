"use client";

import type { GuildEvent, PlayerState } from "@narze/shared";
import { GuildEventTypes, SocketEvents } from "@narze/shared/channels";
import { useCallback, useSyncExternalStore } from "react";
import { apiGet } from "./api";
import { onSocketEvents } from "./socket";

export type PlayingGuilds =
  | { status: "loading" }
  | { status: "failed" }
  | { status: "ready"; ids: ReadonlySet<string> };

const LOADING: PlayingGuilds = { status: "loading" };

/** One per signed-in user, like the server list (use-guilds): the last answer is kept for the tab. */
interface Store {
  view: PlayingGuilds;
  listeners: Set<() => void>;
  stop: (() => void) | null;
  reload: (() => void) | null;
}

const stores = new Map<string, Store>();

function storeOf(userId: string): Store {
  let store = stores.get(userId);
  if (!store) {
    store = { view: LOADING, listeners: new Set(), stop: null, reload: null };
    stores.set(userId, store);
  }
  return store;
}

function set(store: Store, view: PlayingGuilds): void {
  store.view = view;
  for (const listener of store.listeners) listener();
}

function start(store: Store): () => void {
  let live = true;
  let count = 0;
  /** The last event of each Guild and its turn: one that came during a load is newer than the answer. */
  const heard = new Map<string, { at: number; playing: boolean }>();

  const load = async () => {
    const since = count;
    try {
      const res = await apiGet("/api/me/playing");
      if (!res.ok) throw new Error(String(res.status));
      const ids = new Set((await res.json()) as string[]);
      for (const [id, { at, playing }] of heard) {
        if (at <= since) continue;
        if (playing) ids.add(id);
        else ids.delete(id);
      }
      if (live) set(store, { status: "ready", ids });
    } catch {
      // A refresh that fails keeps what is shown; only a first load reports the failure.
      if (live && store.view.status !== "ready") set(store, { status: "failed" });
    }
  };
  void load();
  store.reload = () => {
    if (store.view.status === "failed") set(store, LOADING);
    void load();
  };
  const off = onSocketEvents({
    // The socket is in the room of every Mutual Guild, and of no other, from its handshake on.
    [SocketEvents.playerEvent]: (raw: unknown) => {
      const event = raw as GuildEvent;
      const gone = event?.type === GuildEventTypes.playerGone;
      if (!gone && event?.type !== GuildEventTypes.playerState) return;
      const playing = !gone && (event.data as PlayerState | null)?.current != null;
      count += 1;
      heard.set(event.guildId, { at: count, playing });
      if (store.view.status !== "ready" || store.view.ids.has(event.guildId) === playing) return;
      const ids = new Set(store.view.ids);
      if (playing) ids.add(event.guildId);
      else ids.delete(event.guildId);
      set(store, { status: "ready", ids });
    },
    [SocketEvents.sessionReady]: () => void load(),
  });
  return () => {
    live = false;
    store.reload = null;
    off();
  };
}

/** Tries again after a failed load. */
export function retryPlayingGuilds(userId: string): void {
  stores.get(userId)?.reload?.();
}

/**
 * Which of the user's Mutual Guilds have a current song, paused included, kept live (#199). GuildSummary's
 * `playing` cannot say: it is false while paused, and nothing sends it when a Player is gone.
 */
export function usePlayingGuilds(userId: string): PlayingGuilds {
  const subscribe = useCallback(
    (listener: () => void) => {
      const store = storeOf(userId);
      store.listeners.add(listener);
      if (!store.stop) store.stop = start(store);
      return () => {
        store.listeners.delete(listener);
        if (store.listeners.size > 0) return;
        store.stop?.();
        store.stop = null;
      };
    },
    [userId],
  );
  const snapshot = useCallback(() => storeOf(userId).view, [userId]);
  return useSyncExternalStore(subscribe, snapshot, () => LOADING);
}
