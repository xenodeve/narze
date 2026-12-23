import { describe, expect, test } from "bun:test";
import type { GuildSong, GuildSongPage } from "../src/history";
import { byDay, withNewest, withOlder } from "../src/timeline";

const song = (n: number, over: Partial<GuildSong> = {}): GuildSong => ({
  id: `s${n}`,
  title: `t${n}`,
  author: "YOASOBI",
  uri: `https://x.test/${n}`,
  thumbnail: null,
  durationMs: 1000,
  playedAt: n,
  requester: { id: "1", name: "Ann", avatarUrl: null },
  ...over,
});
/** Songs `from` down to `to`, as one page. */
const page = (from: number, to: number, next: string | null): GuildSongPage => ({
  songs: Array.from({ length: from - to + 1 }, (_, i) => song(from - i)),
  next,
});
const ids = (list: GuildSongPage) => list.songs.map((s) => s.id);

describe("a fresh first page (#197)", () => {
  test("the first one is the timeline", () => {
    expect(withNewest(null, page(3, 1, null))).toEqual(page(3, 1, null));
  });

  test("new songs go on top, none twice, and older ones go on from where they were", () => {
    const merged = withNewest(page(9, 1, "older"), page(11, 7, "top"));
    expect(ids(merged)).toEqual(["s11", "s10", "s9", "s8", "s7", "s6", "s5", "s4", "s3", "s2", "s1"]);
    expect(merged.next).toBe("older");
  });

  test("the fresh copy of a song wins: its person may have turned sharing off", () => {
    const hidden = { songs: [song(5, { requester: null }), song(4)], next: "top" };
    expect(withNewest(page(5, 1, null), hidden).songs[0]?.requester).toBeNull();
  });

  test("a song the server saved late lands in its place", () => {
    const loaded = { songs: [song(6), song(4), song(3), song(2)], next: null };
    expect(ids(withNewest(loaded, page(6, 4, "top")))).toEqual(["s6", "s5", "s4", "s3", "s2"]);
  });

  test("more new songs than a page holds: it starts over, with no hidden gap", () => {
    const fresh = page(30, 21, "top");
    expect(withNewest(page(9, 1, "older"), fresh)).toEqual(fresh);
  });

  test("nothing loaded is older than it: older songs go on from the fresh page", () => {
    const fresh = page(6, 3, "top");
    expect(withNewest(page(5, 4, null), fresh)).toEqual(fresh);
  });
});

describe("an older page (#197)", () => {
  test("goes below, none twice, and moves where the next one starts", () => {
    const grown = withOlder(page(9, 5, "a"), "a", page(5, 2, "b"));
    expect(ids(grown)).toEqual(["s9", "s8", "s7", "s6", "s5", "s4", "s3", "s2"]);
    expect(grown.next).toBe("b");
  });

  test("is left out when the timeline started over while it was on its way", () => {
    const started = page(30, 21, "top");
    expect(withOlder(started, "a", page(5, 2, "b"))).toBe(started);
  });
});

describe("days (#197)", () => {
  const at = (iso: string) => song(Date.parse(iso));
  const days = (songs: GuildSong[], now: string, zone: string) =>
    byDay(songs, Date.parse(now), zone).map((d) => [d.key, d.ago, d.songs.length]);

  test("follow the user's time zone, with today and yesterday named", () => {
    const songs = [
      at("2026-12-23T01:00:00Z"),
      at("2026-12-22T17:00:00Z"),
      at("2026-12-22T16:59:59Z"),
      at("2026-12-20T03:00:00Z"),
    ];
    expect(days(songs, "2026-12-23T02:00:00Z", "Asia/Bangkok")).toEqual([
      ["2026-12-23", "today", 2],
      ["2026-12-22", "yesterday", 1],
      ["2026-12-20", null, 1],
    ]);
    expect(days(songs, "2026-12-23T02:00:00Z", "UTC")).toEqual([
      ["2026-12-23", "today", 1],
      ["2026-12-22", "yesterday", 2],
      ["2026-12-20", null, 1],
    ]);
  });

  test("yesterday is the date before, also after the 25-hour day and across a year", () => {
    // Berlin turned its clocks back on 2026-10-25: 24 hours before 23:30 is still that day.
    expect(days([at("2026-10-24T12:00:00Z")], "2026-10-25T22:30:00Z", "Europe/Berlin")).toEqual([
      ["2026-10-24", "yesterday", 1],
    ]);
    expect(days([at("2026-12-31T12:00:00Z")], "2027-01-01T12:00:00Z", "UTC")).toEqual([["2026-12-31", "yesterday", 1]]);
  });

  test("a day that two pages share is one day", () => {
    const first = { songs: [at("2026-12-22T12:00:00Z"), at("2026-12-22T11:00:00Z")], next: "a" };
    const both = withOlder(first, "a", { songs: [at("2026-12-22T10:00:00Z")], next: null });
    expect(days(both.songs, "2026-12-23T02:00:00Z", "UTC")).toEqual([["2026-12-22", "yesterday", 3]]);
  });
});
