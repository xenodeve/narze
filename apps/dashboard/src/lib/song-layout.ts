"use client";

import { browserChoice, useBrowserChoice } from "./browser-choice";

/**
 * How the song page looks on a wide screen (#199): the song with the Queue beside it, everything side by
 * side, or every server that plays. One choice for this browser, kept across reloads.
 */
export type SongLayout = "sheet" | "split" | "rooms";

const choice = browserChoice<SongLayout>("narze.songLayout", ["sheet", "split", "rooms"]);

export const setSongLayout = choice.write;
export const useSongLayout = (): SongLayout => useBrowserChoice(choice);
