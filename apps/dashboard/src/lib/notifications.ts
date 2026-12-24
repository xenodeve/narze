"use client";

import type { Track } from "@narze/shared";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

const KEY = (guildId: string) => `narze:notify:${guildId}`;

/** Shared by the bell on the song page and the watcher in the app shell (#187). */
const choices = new Map<string, boolean>();
const listeners = new Set<() => void>();

function optedIn(guildId: string): boolean {
  let choice = choices.get(guildId);
  if (choice === undefined) {
    try {
      choice = window.localStorage.getItem(KEY(guildId)) === "1";
    } catch {
      choice = false;
    }
    choices.set(guildId, choice);
  }
  return choice;
}

/**
 * Set once this browser allowed notifications and still would not show one, as phone browsers do. Kept with
 * its version, so a newer one is asked again.
 */
const REFUSED = "narze:notify-refused";
let refused: boolean | undefined;

function hasRefused(): boolean {
  if (refused === undefined) {
    try {
      refused = window.localStorage.getItem(REFUSED) === navigator.userAgent;
    } catch {
      refused = false;
    }
  }
  return refused;
}

function refuse(): void {
  refused = true;
  for (const listener of listeners) listener();
  try {
    window.localStorage.setItem(REFUSED, navigator.userAgent);
  } catch {
    // Without storage it is found out again in the next tab.
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const useOptedIn = (guildId: string) =>
  useSyncExternalStore(
    subscribe,
    () => optedIn(guildId) && !hasRefused(),
    () => false,
  );

/** The opt-in to now-playing notifications (PRODUCT.md #4, #106), per Guild. */
export function useNotifyChoice(guildId: string) {
  // Read in an effect: the server render has no Notification, so reading it while rendering would differ.
  const [denied, setDenied] = useState(false);
  useEffect(() => {
    setDenied(typeof Notification !== "undefined" && Notification.permission === "denied");
  }, []);
  const refused = useSyncExternalStore(subscribe, hasRefused, () => false);

  const toggle = async (on: boolean) => {
    if (on && typeof Notification !== "undefined" && Notification.permission === "default") {
      await Notification.requestPermission().catch(() => "denied");
    }
    choices.set(guildId, on);
    for (const listener of listeners) listener();
    try {
      window.localStorage.setItem(KEY(guildId), on ? "1" : "0");
    } catch {
      // Without storage the choice lasts for this tab only.
    }
  };
  return { optedIn: useOptedIn(guildId), toggle, blocked: denied || refused };
}

/**
 * Notifies when the current track changes, if the user opted in and the browser allows it — not for
 * the track already playing when it mounts. Mounted once, in the app shell, for one Guild.
 */
export function useTrackNotifications(guildId: string, track: Track | null): void {
  const wanted = useOptedIn(guildId);
  const seen = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    const uri = track?.uri ?? null;
    const first = seen.current === undefined;
    const changed = !first && uri !== null && uri !== seen.current;
    seen.current = uri;
    if (!changed || !wanted || !track) return;
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
    try {
      new Notification("กำลังเล่น", { body: `${track.title} — ${track.author}`, tag: `narze-${guildId}` });
    } catch {
      refuse();
    }
  }, [track, wanted, guildId]);
}
