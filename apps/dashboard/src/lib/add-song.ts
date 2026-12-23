"use client";

import { useSyncExternalStore } from "react";
import { type PlayHow, playInGuild, undoPlayNow } from "./control";

/** What is said about the last song added. */
interface Said {
  /** When it was said; new every time, so the same words again are still news. */
  id: number;
  text: string;
  ok: boolean;
  /** Whoever says it, while they are on screen; the app shell's toast does otherwise. */
  place: string;
  undo?: () => void;
}

/** What is said once a song went into a Queue. `into` names its server, where the page is not of that one. */
export const ADDED: Record<PlayHow, (title: string, into?: string) => string> = {
  add: (title, into = "") => `เพิ่ม ${title} ${into}แล้ว`,
  next: (title, into = "") => `เพิ่ม ${title} เป็นเพลงถัดไป${into}แล้ว`,
  now: (title, into = "") => `เล่น ${title} ${into}แล้ว`,
};

/** Longer than this after it was said, the next page does not say it again. */
const FRESH_MS = 10_000;

let said: Said | null = null;
/** The places that say it themselves, now on screen. */
const places = new Set<string>();
const listeners = new Set<() => void>();
const adding = new Set<string>();
/** Counts the users of this tab: an answer to the last one is not for the next. */
let turn = 0;

function publish(next: Said | null): void {
  said = next;
  for (const listener of listeners) listener();
}

export const clearAdded = (): void => publish(null);

/** At sign-out: nothing said to this user, nor still on its way to them, is said to the next. */
export function forgetAdded(): void {
  turn += 1;
  publish(null);
}

/**
 * Adds a song to a server's Queue, and says how it goes at `place`, or in the app shell's toast. Here and
 * not in the page that asked: the answer, and the undo of a play now (#191), outlive that page.
 */
export async function addSong(
  guild: { id: string; name?: string },
  song: { title: string; query: string; how?: PlayHow },
  place = "",
): Promise<void> {
  const how = song.how ?? "add";
  // A second press while the first is on its way is not a second song.
  const press = `${guild.id} ${how} ${song.query}`;
  if (adding.has(press)) return;
  adding.add(press);
  const mine = turn;
  const say = (text: string, ok = true, undo?: () => void) => {
    if (mine === turn) publish({ id: Date.now() + Math.random(), text, ok, place, undo });
  };
  const into = guild.name ? `ใน ${guild.name} ` : "";
  say(`${how === "now" ? "กำลังเปิด" : "กำลังเพิ่ม"} ${song.title} ${into}`.trim());
  const result = await playInGuild(guild.id, song.query, how).finally(() => adding.delete(press));
  if (!result.ok) {
    return say(`${how === "now" ? "เล่น" : "เพิ่ม"}${into}ไม่ได้: ${result.text ?? "ลองอีกครั้ง"}`, false);
  }
  const { undo } = result;
  // The button stays for a moment while its toast leaves: it works once.
  let used = false;
  const run = async (id: string) => {
    if (used) return;
    used = true;
    say("กำลังเลิกทำ");
    const { text, ok } = await undoPlayNow(guild.id, id);
    say(text, ok);
  };
  say(ADDED[how](song.title, into), true, undo ? () => void run(undo) : undefined);
}

/** `place` is on screen, until the returned function is called. What it was saying then goes to the toast. */
export function sayAt(place: string): () => void {
  places.add(place);
  return () => {
    places.delete(place);
    publish(said?.place === place && Date.now() - said.id > FRESH_MS ? null : said);
  };
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** What `place` has to say; without one, what is left for the app shell's toast. */
export function useAdded(place?: string): Said | null {
  const read = () => (said && (place ? said.place === place : !places.has(said.place)) ? said : null);
  return useSyncExternalStore(subscribe, read, () => null);
}
