"use client";

import { useSyncExternalStore } from "react";
import { type PlayHow, playInGuild, undoPlay } from "./control";

/** What is said about the last song added. */
interface Said {
  /** The press it is about: its words change in place, from on its way to done or undone. */
  id: number;
  text: string;
  /** Where the song goes. */
  guildId: string;
  /** Whoever says it, while they are on screen; the app shell's toast does otherwise. */
  place: string;
  undo?: () => void;
}

/** What is said once a song is where it was asked to go. Without a `place` in the Queue it plays already. */
const added = (title: string, how: PlayHow, place?: number): string =>
  place === undefined ? `กำลังเล่น ${title}` : how === "next" ? "จะเล่นเป็นเพลงถัดไป" : `เพิ่มแล้ว อยู่ลำดับที่ ${place}`;

let said: Said | null = null;
/** The places that say it themselves, now on screen. */
const places = new Set<string>();
const listeners = new Set<() => void>();
const adding = new Set<string>();
/** Counts the users of this tab: an answer to the last one is not for the next. */
let turn = 0;
let presses = 0;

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
 * not in the page that asked: the answer, and the undo (#191, #207), outlive that page.
 */
export async function addSong(
  guild: { id: string },
  song: { title: string; query: string; how?: PlayHow },
  place = "",
): Promise<void> {
  const how = song.how ?? "add";
  // A second press while the first is on its way is not a second song.
  const press = `${guild.id} ${how} ${song.query}`;
  if (adding.has(press)) return;
  adding.add(press);
  const mine = turn;
  presses += 1;
  const id = presses;
  const say = (text: string, undo?: () => void) => {
    if (mine === turn) publish({ id, text, guildId: guild.id, place, undo });
  };
  say(`${how === "now" ? "กำลังเปิด" : "กำลังเพิ่ม"} ${song.title}`);
  const result = await playInGuild(guild.id, song.query, how).finally(() => adding.delete(press));
  if (!result.ok) return say(`${how === "now" ? "เล่น" : "เพิ่ม"}ไม่ได้: ${result.text ?? "ลองอีกครั้ง"}`);
  // Good news about an older press does not take a newer one's undo away.
  if (said && said.id > id) return;
  const { undo, place: at } = result;
  // The button stays for a moment while its toast leaves: it works once.
  let used = false;
  const run = async (token: string) => {
    if (used) return;
    used = true;
    say("กำลังเลิกทำ");
    const refused = await undoPlay(guild.id, token);
    say(refused ?? (at === undefined ? "กลับไปเล่นเพลงเดิมต่อแล้ว" : `เอา ${song.title} ออกแล้ว`));
  };
  say(added(song.title, how, at), undo ? () => void run(undo) : undefined);
}

/** `place` is on screen, until the returned function is called. What it was saying then goes to the toast. */
export function sayAt(place: string): () => void {
  places.add(place);
  return () => {
    places.delete(place);
    publish(said);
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
