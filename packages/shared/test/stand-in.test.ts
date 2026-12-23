import { describe, expect, test } from "bun:test";
import { standInIndex } from "../src/stand-in";

describe("standInIndex (#192)", () => {
  // Literal pairs: a change to the hash gives every song another picture, so it must be on purpose.
  test("a song keeps its picture", () => {
    expect(standInIndex("https://music.youtube.com/watch?v=lemon", 16)).toBe(11);
    expect(standInIndex("https://music.youtube.com/watch?v=idol", 16)).toBe(0);
    expect(standInIndex("https://open.spotify.com/track/1", 16)).toBe(10);
  });

  test("a YouTube song found by search and the same one playing get the same picture", () => {
    expect(standInIndex("https://www.youtube.com/watch?v=lemon", 16)).toBe(
      standInIndex("https://music.youtube.com/watch?v=lemon", 16),
    );
  });

  test("always names a picture of the set, and uses all of it", () => {
    const used = new Set(Array.from({ length: 500 }, (_, i) => standInIndex(`https://x.test/${i}`, 16)));
    used.add(standInIndex("", 16));
    expect([...used].sort((a, b) => a - b)).toEqual(Array.from({ length: 16 }, (_, i) => i));
  });
});
