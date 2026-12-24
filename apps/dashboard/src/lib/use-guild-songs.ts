"use client";

import { type GuildSongPage, type PlayerState, SocketEvents, withNewest, withOlder } from "@narze/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { guildSongs } from "./history";
import { onSocketEvents } from "./socket";

/** The Bot tells of a new song first and saves it right after: by then it is in the list. */
const SAVED_AFTER_MS = 2_000;

/** Names what plays now: the same song right after itself is another play (#212). Empty when nothing plays. */
export const playOf = (state: PlayerState | null): string =>
  state?.current ? `${state.current.uri} ${state.startedAt ?? ""}` : "";

/**
 * The songs played in one Guild (#197), and older ones on request. `playing` is what plays now (`playOf`),
 * undefined until known: a change means the list has a new song. Mount it per Guild (`key`),
 * so an answer for the last Guild has no list to land in.
 */
export function useGuildSongs(guildId: string, playing: string | undefined) {
  const [songs, setSongs] = useState<GuildSongPage | null | "failed">(null);
  const [older, setOlder] = useState<"idle" | "loading" | "failed">("idle");

  // First pages may answer out of order: one asked for earlier than the one shown is dropped.
  const asked = useRef(0);
  const shown = useRef(0);
  const refresh = useCallback(async () => {
    asked.current += 1;
    const ask = asked.current;
    const page = await guildSongs(guildId);
    // A refresh that fails keeps the list; only a first load reports it.
    if (!page) return setSongs((now) => now ?? "failed");
    if (ask < shown.current) return;
    shown.current = ask;
    setSongs((now) => withNewest(now === "failed" ? null : now, page));
  }, [guildId]);

  useEffect(() => {
    void refresh();
    // Songs that started while the socket was down were missed.
    return onSocketEvents({ [SocketEvents.sessionReady]: () => void refresh() });
  }, [refresh]);

  useEffect(() => {
    if (playing === undefined) return;
    const timer = setTimeout(() => void refresh(), SAVED_AFTER_MS);
    return () => clearTimeout(timer);
  }, [playing, refresh]);

  const next = songs === null || songs === "failed" ? null : songs.next;
  // One at a time, whether the scroll or the button asked.
  const busy = useRef(false);
  const loadOlder = useCallback(async () => {
    if (!next || busy.current) return;
    busy.current = true;
    setOlder("loading");
    const page = await guildSongs(guildId, next);
    busy.current = false;
    setOlder(page ? "idle" : "failed");
    if (page) setSongs((now) => (now === null || now === "failed" ? now : withOlder(now, next, page)));
  }, [guildId, next]);

  const retry = useCallback(() => {
    setSongs(null);
    void refresh();
  }, [refresh]);

  return { songs, retry, older, loadOlder };
}
