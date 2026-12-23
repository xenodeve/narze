import type { GuildSong, GuildSongPage } from "./history";

/**
 * The History timeline (#197): the Guild Songs loaded so far, newest first, and where older ones
 * start (`next`, null at the end). It grows at both ends: a fresh first page, and older pages.
 */

/**
 * Puts a fresh first page on top of what is loaded. Songs are matched by id, and the fresh copy wins:
 * its person may have turned sharing off. When more was played than one page holds since the last
 * look, the two do not meet; the timeline then starts over from the fresh page instead of hiding a gap.
 */
export function withNewest(loaded: GuildSongPage | null, page: GuildSongPage): GuildSongPage {
  const last = page.songs.at(-1);
  if (!loaded || !last || page.next === null) return page;
  const fresh = new Set(page.songs.map((s) => s.id));
  if (!loaded.songs.some((s) => fresh.has(s.id))) return page;
  const below = loaded.songs.filter((s) => !fresh.has(s.id) && s.playedAt <= last.playedAt);
  return below.length > 0 ? { songs: [...page.songs, ...below], next: loaded.next } : page;
}

/** Adds the page asked for with `before` below; not when the timeline has started over since. */
export function withOlder(loaded: GuildSongPage, before: string, page: GuildSongPage): GuildSongPage {
  if (loaded.next !== before) return loaded;
  const known = new Set(loaded.songs.map((s) => s.id));
  return { songs: [...loaded.songs, ...page.songs.filter((s) => !known.has(s.id))], next: page.next };
}

export interface SongDay {
  /** `2026-12-23`. */
  key: string;
  ago: "today" | "yesterday" | null;
  songs: GuildSong[];
}

/**
 * Songs, newest first, by the calendar day they started in `timeZone` (absent: this machine's).
 * Always from the whole timeline, so a day that two pages share is still one day.
 */
export function byDay(songs: GuildSong[], now: number, timeZone?: string): SongDay[] {
  // Swedish writes a date as 2026-12-23.
  const format = new Intl.DateTimeFormat("sv-SE", { year: "numeric", month: "2-digit", day: "2-digit", timeZone });
  const today = format.format(now);
  // The date before, not 24 hours ago: a day that changes the clock is 23 or 25 hours long.
  const midnight = new Date(`${today}T00:00:00Z`);
  midnight.setUTCDate(midnight.getUTCDate() - 1);
  const yesterday = midnight.toISOString().slice(0, 10);
  const days: SongDay[] = [];
  for (const song of songs) {
    const key = format.format(song.playedAt);
    const day = days.at(-1);
    if (day?.key === key) day.songs.push(song);
    else days.push({ key, ago: key === today ? "today" : key === yesterday ? "yesterday" : null, songs: [song] });
  }
  return days;
}
