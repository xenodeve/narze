import { describe, expect, test } from "bun:test";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ListeningSession, type Track, trackKey } from "@narze/shared";
import { createHistory, createSessionFile, playFlags } from "../src/history/history";
import { createSessionRecorder, type SessionRecord } from "../src/history/session-recorder";

const G = "939000000000000001";
const uma = { id: "100000000000000001", name: "Uma", avatarUrl: null };
const track = (over: Partial<Track> = {}): Track => ({
  uri: "https://www.youtube.com/watch?v=abcdefghijk",
  source: "youtube",
  title: "Idol",
  author: "YOASOBI",
  durationMs: 213_000,
  artworkUrl: null,
  requester: uma,
  ...over,
});

describe("isMusic / isVideo (#108, spec #33, #115)", () => {
  test("Spotify and YouTube Music are music; a YouTube upload asks the category", async () => {
    expect(await playFlags(track({ source: "spotify", uri: "https://open.spotify.com/track/x" }))).toEqual({
      isMusic: true,
      isVideo: false,
    });
    expect(await playFlags(track({ uri: "https://music.youtube.com/watch?v=abcdefghijk" }))).toEqual({
      isMusic: true,
      isVideo: false,
    });
    const facts = async (id: string) =>
      id === "abcdefghijk" ? { categoryId: "10", topics: [], description: "" } : null;
    expect(await playFlags(track(), facts)).toEqual({ isMusic: true, isVideo: false });
    expect(await playFlags(track(), async () => ({ categoryId: "24", topics: [], description: "" }))).toEqual({
      isMusic: false,
      isVideo: true,
    });
    // "- Topic" channels are music even without the YouTube Data API.
    expect(await playFlags(track({ author: "YOASOBI - Topic" }))).toEqual({ isMusic: true, isVideo: false });
  });
});

const song = (title: string, playedAt: number) => ({
  title,
  author: "YOASOBI",
  uri: `https://x.test/${title}`,
  thumbnail: null,
  durationMs: 1,
  playedAt,
  requester: uma,
});

describe("the local sessions file (#108)", () => {
  test("one written before #194 keeps every song: all unsaved, in order, the channel unknown", async () => {
    const dir = await mkdtemp(join(tmpdir(), "sessions-"));
    try {
      const path = join(dir, "listening-sessions.json");
      const old: ListeningSession = {
        id: `${G}-1`,
        guildId: G,
        guildName: "Club",
        channelId: null,
        startTime: 1,
        endTime: null,
        isActive: true,
        tracks: [song("Idol", 1), song("Lemon", 2)],
        participants: [{ ...uma, joinedAt: 1 }],
      };
      await writeFile(path, JSON.stringify([old]));
      const saves: SessionRecord[] = [];
      const recorder = createSessionRecorder({
        store: { save: async (s) => void saves.push(structuredClone(s)), closeActive: async () => {} },
        file: createSessionFile(path),
        publish: () => {},
        now: () => 9,
      });
      await recorder.restore([G]);
      const { tracks: _, ...summary } = old;
      expect(saves).toEqual([
        {
          ...summary,
          isActive: false,
          endTime: 9,
          trackCount: 2,
          track: song("Lemon", 2),
          pending: [
            { ...song("Idol", 1), seq: 0, channelVisible: null },
            { ...song("Lemon", 2), seq: 1, channelVisible: null },
          ],
        },
      ]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("round-trips, and a damaged file reads as nothing", async () => {
    const dir = await mkdtemp(join(tmpdir(), "sessions-"));
    try {
      const file = createSessionFile(join(dir, "listening-sessions.json"));
      expect(await file.read()).toEqual([]);
      const session: SessionRecord = {
        id: `${G}-1`,
        guildId: G,
        guildName: "Club",
        channelId: null,
        startTime: 1,
        endTime: null,
        isActive: true,
        trackCount: 3,
        track: { ...song("Lemon", 2), requester: uma },
        pending: [{ ...song("Lemon", 2), seq: 2, channelVisible: false }],
        participants: [],
      };
      await file.write([session]);
      expect(await file.read()).toEqual([session]);
      expect((await readdir(dir)).filter((n) => n.endsWith(".tmp"))).toEqual([]);
      await writeFile(join(dir, "listening-sessions.json"), "{not json");
      expect(await file.read()).toEqual([]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("a track start (#108)", () => {
  test("joins the session with the room's members and records one play for the requester", async () => {
    const plays: unknown[] = [];
    const saves: Array<{ participants: Array<{ id: string }> }> = [];
    const history = createHistory({
      store: {
        save: async (s) => void saves.push(structuredClone(s)),
        closeActive: async () => {},
        recordPlay: async (guildId, discordId, play) => void plays.push({ guildId, discordId, play }),
      },
      file: { read: async () => [], write: async () => {} },
      publish: () => {},
      guildName: () => "Club",
      members: () => [{ id: "100000000000000002", name: "Val", avatarUrl: null }],
      visible: () => true,
    });
    history.hook.trackStarted(G, track({ source: "spotify", uri: "https://open.spotify.com/track/x" }), "93");
    await Bun.sleep(5);
    expect(saves[0]?.participants.map((p) => p.id)).toEqual(["100000000000000002", uma.id]);
    expect(plays).toEqual([
      {
        guildId: G,
        discordId: uma.id,
        play: {
          trackId: trackKey("Idol", "YOASOBI"),
          title: "Idol",
          artist: "YOASOBI",
          uri: "https://open.spotify.com/track/x",
          thumbnail: null,
          durationMs: 213_000,
          source: "spotify",
          isMusic: true,
          isVideo: false,
        },
      },
    ]);
  });
});

test("a track start records whether every member could see its voice channel (#194)", async () => {
  const saves: SessionRecord[] = [];
  const asked: string[][] = [];
  const history = createHistory({
    store: {
      save: async (s) => void saves.push(structuredClone(s)),
      closeActive: async () => {},
      recordPlay: async () => {},
    },
    file: { read: async () => [], write: async () => {} },
    publish: () => {},
    guildName: () => "Club",
    members: () => [],
    visible: (...where) => {
      asked.push(where);
      return where[1] === "93";
    },
  });
  history.hook.trackStarted(G, track(), "93");
  history.hook.trackStarted(G, track(), "94");
  history.hook.trackStarted(G, track(), null);
  await history.flush();
  const pending = new Map(saves.flatMap((s) => s.pending).map((t) => [t.seq, t.channelVisible]));
  expect([...pending]).toEqual([
    [0, true],
    [1, false],
    [2, null],
  ]);
  // Without a channel there is nothing to look up.
  expect(asked).toEqual([
    [G, "93"],
    [G, "94"],
  ]);
});

test("a recovered track is not a new play (#108 review)", async () => {
  const plays: unknown[] = [];
  const history = createHistory({
    store: {
      save: async () => {},
      closeActive: async () => {},
      recordPlay: async (...args) => void plays.push(args),
    },
    file: { read: async () => [], write: async () => {} },
    publish: () => {},
    guildName: () => "Club",
    members: () => [],
    visible: () => true,
  });
  history.hook.trackStarted(G, track({ source: "spotify", uri: "https://open.spotify.com/track/x" }), "93", true);
  await Bun.sleep(5);
  expect(plays).toEqual([]);
});
