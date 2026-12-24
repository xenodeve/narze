import { expect, test } from "bun:test";
import { sameSong } from "../src/music/same-song";

const wanted = { title: "จีบใหม่", artists: ["BENT KITTITAT"], durationMs: 233_000 };
const of = (author: string, title: string, seconds: number) => ({ info: { author, title, duration: seconds * 1000 } });

test("the artist's own upload is taken, wherever it stands", () => {
  const right = of("BENT KITTITAT - Topic", "จีบใหม่", 233);
  expect(sameSong(wanted, [of("Mercury Goldfish", "จีบใหม่ (Reboot)", 246), of("X", "จีบใหม่", 232), right])).toBe(right);
});

test("two of title, artist and length are enough", () => {
  // Named in another script.
  const idol = { title: "アイドル", artists: ["YOASOBI"], durationMs: 213_000 };
  expect(sameSong(idol, [of("YOASOBI", "Idol", 214)])).not.toBeNull();
  expect(sameSong(wanted, [of("เบนท์ กิตติทัต", "จีบใหม่", 233)])).not.toBeNull();
  // A music video is longer.
  expect(sameSong(wanted, [of("BENT KITTITAT", "จีบใหม่", 260)])).not.toBeNull();
});

test("one is not: a namesake, another song of the artist, a song that happens to be as long", () => {
  expect(sameSong(wanted, [of("Somebody", "จีบใหม่", 180)])).toBeNull();
  expect(sameSong(wanted, [of("BENT KITTITAT", "รักแฟน", 155)])).toBeNull();
  expect(sameSong(wanted, [of("Somebody", "ลาก่อน", 233)])).toBeNull();
  expect(sameSong(wanted, [])).toBeNull();
});

test("the artist is a whole name in the author, not letters of another name or of the title", () => {
  const by = (artist: string, title: string) => ({ title, artists: [artist], durationMs: 187_000 });
  expect(sameSong(by("V", "Slow Dancing"), [of("Olivia Someone", "Slow Dancing", 240)])).toBeNull();
  expect(sameSong(by("Bad Company", "Bad Company"), [of("Five Finger Death Punch", "Bad Company", 262)])).toBeNull();
  expect(sameSong(by("", "Stay"), [of("Anyone", "Stay", 240)])).toBeNull();
  expect(sameSong(by("Ado", "Show"), [of("Someone & Ado", "Show", 240)])).not.toBeNull();
  expect(sameSong(by("Tyler, The Creator", "Yonkers"), [of("Tyler, The Creator", "Yonkers", 240)])).not.toBeNull();
});

test("another song of the artist is not taken because it happens to be as long", () => {
  expect(sameSong(wanted, [of("BENT KITTITAT", "รักแฟน", 234)])).toBeNull();
  const remaster = { title: "Song A - Remastered 2011", artists: ["Queen"], durationMs: 200_000 };
  const right = of("Queen", "Song A (Remastered 2011)", 200);
  expect(sameSong(remaster, [of("Queen", "Song B", 201), right])).toBe(right);
});

test("artist and length are not enough for a title that is plainly another one", () => {
  const by = (artist: string, title: string) => ({ title, artists: [artist], durationMs: 200_000 });
  expect(sameSong(by("Кино", "Кукушка"), [of("Кино", "Группа крови", 200)])).toBeNull();
  expect(sameSong(by("Prince", "1999"), [of("Prince", "Kiss", 200)])).toBeNull();
  expect(sameSong(by("Someone", "Love"), [of("Someone", "Lovely Day", 200)])).toBeNull();
});

test("a title is the same with other quotes, dots or accents", () => {
  for (const [wants, has] of [
    ["Don't Stop Believin'", "Don’t Stop Believin’"],
    ["Mr. Brightside", "Mr Brightside"],
    ["Señorita", "Senorita"],
  ] as const)
    expect(sameSong({ title: wants }, [of("Anyone", has, 200)])).not.toBeNull();
  // Marks are letters in Thai and in Japanese.
  expect(sameSong({ title: "เสือ" }, [of("Anyone", "เสื่อ", 200)])).toBeNull();
  expect(sameSong({ title: "ハハ" }, [of("Anyone", "パパ", 200)])).toBeNull();
  expect(sameSong({ title: "???" }, [of("Anyone", "!!!", 200)])).toBeNull();
});

test("when only the title is known it has to be the same, whatever its case and spaces", () => {
  expect(sameSong({ title: "Lemon" }, [of("A", "Lemon Tree", 100), of("B", " LEMON ", 100)])?.info.author).toBe("B");
  expect(sameSong({ title: "จีบใหม่" }, [of("Mercury Goldfish", "จีบใหม่ (Reboot)", 246)])).toBeNull();
});
