"use client";

import type { GuildEvent, PermissionView, PlayerState, VoiceEventType } from "@narze/shared";
import { GuildEventTypes, SocketEvents } from "@narze/shared/channels";
import { EMPTY_SNAPSHOT, type PlayerSnapshot, reducePlayer } from "@narze/shared/queue";
import { useCallback, useSyncExternalStore } from "react";
import { apiGet } from "./api";
import { useUserId } from "./session";
import { onSocketEvents } from "./socket";

export type PlayerView =
  | { status: "loading" }
  | { status: "forbidden" }
  | { status: "failed" }
  /**
   * `state.syncedAt` is already on this browser's clock. `jumping` is the queue index announced by
   * `queue:jump` (spec #39), shown until the queue update that follows it.
   */
  | {
      status: "ready";
      state: PlayerState | null;
      permission: Permission;
      jumping: number | null;
      /** A voice drop (spec #28): the Bot is reconnecting, or gave up. */
      voice: VoiceStatus;
    };

/** The caller's Control Permission in this Guild, kept live by `permission:update` (#101). */
export type Permission = PermissionView;

const UNKNOWN: Permission = { canControl: false, reason: "not-in-voice" };

/** Moves `syncedAt` from the server's clock to ours, given one reading of both clocks. */
const onLocalClock = (state: PlayerState, serverNow: number, localNow: number): PlayerState => {
  const shift = localNow - serverNow;
  return {
    ...state,
    syncedAt: state.syncedAt + shift,
    lastSeekAt: state.lastSeekAt === null ? null : state.lastSeekAt + shift,
  };
};

const JUMP_TIMEOUT_MS = 3_000;

export type VoiceStatus = "reconnecting" | "failed" | null;
const VOICE_STATUS: Record<VoiceEventType, VoiceStatus> = {
  [GuildEventTypes.voiceDisconnect]: "reconnecting",
  [GuildEventTypes.voiceReconnected]: null,
  [GuildEventTypes.voiceReconnectFailed]: "failed",
};

const LOADING: PlayerView = { status: "loading" };

/**
 * One store per user and Guild (#187): the song page, the playing bar, the Queue and the
 * notifications share one fetch and one socket subscription, so they never disagree. The app shell
 * keeps the current Guild's open, so changing page neither drops nor repeats it.
 */
interface Store {
  view: PlayerView;
  listeners: Set<() => void>;
  stop: () => void;
  reload: () => void;
}

const stores = new Map<string, Store>();
const keyOf = (guildId: string, userId: string) => `${userId}|${guildId}`;

function set(store: Store, view: PlayerView): void {
  store.view = view;
  for (const listener of store.listeners) listener();
}

/**
 * One Guild's Player State: loaded from the Backend's Hot Cache, then kept live from the Guild
 * room's events, reconciled by revision (ADR-0007) — older events dropped, a gap refetches.
 */
function start(guildId: string): Store {
  let live = true;
  /** What the server last said, before clock conversion (the reducer's input). */
  let snapshot: PlayerSnapshot = EMPTY_SNAPSHOT;
  /** Bumped by every applied event, so a load that started earlier cannot overwrite a newer event. */
  let applied = 0;
  /** The same for permission: an update that came during a load is newer than the load's answer. */
  let permitted = 0;
  let permission = UNKNOWN;
  /** A jump whose queue update never arrives (the Bot failed after announcing it) still ends. */
  let jumpTimer: ReturnType<typeof setTimeout> | undefined;

  const patch = (change: Partial<Omit<Extract<PlayerView, { status: "ready" }>, "status">>) => {
    if (store.view.status === "ready") set(store, { ...store.view, ...change });
  };

  const load = async () => {
    const [appliedBefore, permittedBefore] = [applied, permitted];
    try {
      const res = await apiGet(`/api/guilds/${guildId}/player`);
      if (res.status === 403) {
        if (live) set(store, { status: "forbidden" });
        return;
      }
      if (!res.ok) throw new Error(String(res.status));
      const body = (await res.json()) as { state: PlayerState | null; now: number; permission: Permission };
      if (!live) return;
      if (permitted === permittedBefore) permission = body.permission ?? UNKNOWN;
      if (applied !== appliedBefore) {
        patch({ permission });
        return;
      }
      snapshot = body.state
        ? { state: body.state, revision: body.state.revision, epoch: body.state.epoch }
        : EMPTY_SNAPSHOT;
      set(store, {
        status: "ready",
        state: body.state ? onLocalClock(body.state, body.now, Date.now()) : null,
        permission,
        jumping: null,
        voice: null,
      });
    } catch {
      // A refresh that fails keeps what is shown; only a first load reports the failure.
      if (live && store.view.status !== "ready") set(store, { status: "failed" });
    }
  };

  const onEvent = (raw: unknown) => {
    const event = raw as GuildEvent;
    if (event?.guildId !== guildId) return;
    if (event.type === GuildEventTypes.queueJump) {
      const { fromIndex } = event.data as { fromIndex: number };
      patch({ jumping: fromIndex });
      clearTimeout(jumpTimer);
      jumpTimer = setTimeout(() => patch({ jumping: null }), JUMP_TIMEOUT_MS);
      return;
    }
    const voice = VOICE_STATUS[event.type as VoiceEventType];
    if (voice !== undefined) {
      const recovering = (event.data as { recovering?: boolean } | null)?.recovering;
      patch({ voice: event.type === GuildEventTypes.voiceDisconnect && !recovering ? null : voice });
      return;
    }
    const { next, decision } = reducePlayer(snapshot, event);
    if (decision === "drop") return;
    if (decision === "refetch") {
      void load();
      return;
    }
    applied += 1;
    snapshot = next;
    const before = store.view;
    // The event carries the Bot time it was sent; that is close enough to "now" on arrival.
    set(store, {
      status: "ready",
      state: next.state ? onLocalClock(next.state, event.ts, Date.now()) : null,
      permission,
      jumping: null,
      // A Player that is gone has no voice connection left to recover.
      voice: before.status === "ready" && next.state ? before.voice : null,
    });
    // Who may control changes when the Player is gone, but no update says so; and after a failed load
    // it was never known. The next page used to fetch it again, which a store that stays open does not.
    if (event.type === GuildEventTypes.playerGone || before.status === "failed") void load();
  };

  const onPermission = (raw: unknown) => {
    const update = raw as { guildId?: string } & Permission;
    if (update?.guildId !== guildId) return;
    permitted += 1;
    permission = { canControl: update.canControl, reason: update.reason, voice: update.voice };
    patch({ permission });
  };

  const off = onSocketEvents({
    [SocketEvents.playerEvent]: onEvent,
    [SocketEvents.permissionUpdate]: onPermission,
    [SocketEvents.sessionReady]: () => void load(),
  });
  const store: Store = {
    view: LOADING,
    listeners: new Set(),
    stop: () => {
      live = false;
      clearTimeout(jumpTimer);
      off();
    },
    reload: () => {
      if (store.view.status === "failed") set(store, LOADING);
      void load();
    },
  };
  void load();
  return store;
}

/** Tries one Guild's Player again (the retry button of a failed load). */
export function retryPlayer(guildId: string, userId: string): void {
  stores.get(keyOf(guildId, userId))?.reload();
}

/**
 * One Guild's Player for the signed-in user, live and shared by every caller. Closed when nobody
 * uses it any more, so a Guild opened again later never shows the song it was left with. An empty
 * `guildId` or `userId` is not known yet: nothing to fetch.
 */
export function usePlayer(guildId: string, userId: string): PlayerView {
  const key = keyOf(guildId, userId);
  const known = guildId !== "" && userId !== "";
  const subscribe = useCallback(
    (listener: () => void) => {
      if (!known) return () => {};
      let store = stores.get(key);
      if (!store) {
        store = start(guildId);
        stores.set(key, store);
      }
      const joined = store;
      joined.listeners.add(listener);
      return () => {
        joined.listeners.delete(listener);
        if (joined.listeners.size > 0) return;
        joined.stop();
        stores.delete(key);
      };
    },
    [key, known, guildId],
  );
  const snapshot = useCallback(() => stores.get(key)?.view ?? LOADING, [key]);
  return useSyncExternalStore(subscribe, snapshot, () => LOADING);
}

/** Whether this user may only watch in this Guild; not said before it is known, which can be after the Player (#187). */
export function useLocked(guildId: string): boolean {
  const player = usePlayer(guildId, useUserId());
  return player.status === "ready" && player.permission !== UNKNOWN && !player.permission.canControl;
}
