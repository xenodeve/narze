import { describe, expect, test } from "bun:test";
import type { PlayerState } from "../src/player";
import { progressAt, startTimes } from "../src/progress";

// Spec #103: client-interpolated progress never jumps backwards by < 5 s unless a seek just happened.
const NO_SEEK = Number.NEGATIVE_INFINITY;
const playing = { positionMs: 10_000, syncedAt: 1_000, paused: false, durationMs: 200_000 };

describe("progressAt (spec #103)", () => {
  test("while playing, progress advances with the clock from the last sync", () => {
    expect(progressAt(playing, 4_000, 12_000, NO_SEEK)).toBe(13_000);
  });

  test("never passes the track length", () => {
    expect(progressAt({ ...playing, durationMs: 11_000 }, 9_000, 10_500, NO_SEEK)).toBe(11_000);
  });

  test("a server value up to 5 s behind what is shown is ignored, so the bar never ticks backwards", () => {
    expect(progressAt(playing, 1_000, 14_000, NO_SEEK)).toBe(14_000);
  });

  test("a jump back of 5 s or more is applied (a real rewind)", () => {
    expect(progressAt(playing, 1_000, 15_000, NO_SEEK)).toBe(10_000);
  });

  test("within 2 s of a seek even a small backwards jump is applied", () => {
    expect(progressAt(playing, 1_000, 14_000, 0)).toBe(10_000);
    expect(progressAt(playing, 3_000, 14_000, 0)).toBe(14_000);
  });

  test("while paused the bar holds, and snaps to the server only past 5 s or right after a seek", () => {
    const paused = { ...playing, paused: true };
    expect(progressAt(paused, 9_000, 12_000, NO_SEEK)).toBe(12_000);
    expect(progressAt(paused, 9_000, 16_000, NO_SEEK)).toBe(10_000);
    expect(progressAt(paused, 9_000, 12_000, 8_000)).toBe(10_000);
  });
});

describe("startTimes (#198)", () => {
  const track = (durationMs: number) => ({ durationMs }) as NonNullable<PlayerState["current"]>;
  const state = {
    current: track(200_000),
    positionMs: 50_000,
    syncedAt: 1_000_000,
    paused: false,
    loop: "off" as const,
    queue: [track(60_000), track(90_000)],
  };

  test("each song starts when the ones before it end; the last time is the end of the Queue", () => {
    expect(startTimes(state)).toEqual([1_150_000, 1_210_000, 1_300_000]);
    // A Queue that repeats is still played once in this order.
    expect(startTimes({ ...state, loop: "queue" })).toEqual([1_150_000, 1_210_000, 1_300_000]);
  });

  test("an empty Queue has only its end", () => {
    expect(startTimes({ ...state, queue: [] })).toEqual([1_150_000]);
  });

  test("paused, or repeating one song, nobody can say", () => {
    expect(startTimes({ ...state, paused: true })).toEqual([null, null, null]);
    expect(startTimes({ ...state, loop: "track" })).toEqual([null, null, null]);
  });

  test("nothing after a song of unknown length can be told", () => {
    expect(startTimes({ ...state, queue: [track(0), track(90_000)] })).toEqual([1_150_000, null, null]);
    expect(startTimes({ ...state, current: track(0) })).toEqual([null, null, null]);
    expect(startTimes({ ...state, current: null })).toEqual([null, null, null]);
  });
});
