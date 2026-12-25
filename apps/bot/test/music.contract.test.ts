import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type FakeLavalink, startFakeLavalink } from "@narze/fake-lavalink";
import { DEFAULT_REDIS_URL, GuildEventTypes, type PlayerState, PlayerStateSchema, RedisKeys } from "@narze/shared";
import Redis from "ioredis";
import type { LavalinkManager } from "lavalink-client";
import { createLavalink } from "../src/lavalink";
import type { Notice } from "../src/music/format";
import { createMusic, type Music } from "../src/music/music";
import { createPlayerPublisher } from "../src/music/player-state";
import { createSnapshotStore } from "../src/music/queue-snapshot";

const BOT = { id: "1100000000000000001", username: "narze-test" };
const GUILD = "960000000000000001";
const VOICE = "70";
const TEXT = "71";
const dee = { id: "500000000000000001", name: "Dee", avatarUrl: null };
const CATALOG = [
  { title: "Lemon", author: "Kenshi Yonezu", uri: "https://music.youtube.com/watch?v=lemon", lengthMs: 255_000 },
  { title: "Idol", author: "YOASOBI", uri: "https://music.youtube.com/watch?v=idol", lengthMs: 213_000 },
  { title: "Gurenge", author: "LiSA", uri: "https://music.youtube.com/watch?v=gurenge", lengthMs: 239_000 },
  {
    title: "Pretender",
    author: "Official HIGE DANdism",
    uri: "https://music.youtube.com/watch?v=pretender",
    lengthMs: 326_000,
  },
];

const MIX_URL = "https://www.youtube.com/watch?v=lemon&list=RDlemon";
const PLAYLIST_URL = "https://music.youtube.com/playlist?list=PLanime";
const PLAYLISTS = [
  {
    name: "Anime Hits",
    url: PLAYLIST_URL,
    tracks: [CATALOG[1], CATALOG[2], CATALOG[3]].filter((t) => t !== undefined),
  },
  { name: "Mix - Lemon", url: MIX_URL, tracks: [CATALOG[0], CATALOG[1]].filter((t) => t !== undefined) },
];

const redis = new Redis(process.env.REDIS_URL ?? DEFAULT_REDIS_URL);
let fake: FakeLavalink;
let lavalink: LavalinkManager;
let music: Music;
let voicePackets: Array<Record<string, unknown>>;
let notices: Array<{ channelId: string; notice: Notice }>;
let clock: number;
let jumpSpy: (data: { fromIndex: number; title: string }) => unknown = () => {};

const stored = async (): Promise<PlayerState | null> => {
  const raw = await redis.get(RedisKeys.playerState(GUILD));
  return raw ? PlayerStateSchema.parse(JSON.parse(raw)) : null;
};

async function eventually<T>(read: () => Promise<T> | T, ok: (v: T) => boolean, ms = 2000): Promise<T> {
  const until = Date.now() + ms;
  let value = await read();
  while (!ok(value) && Date.now() < until) {
    await Bun.sleep(10);
    value = await read();
  }
  return value;
}

/** A Bot process's Lavalink manager, connected to the fake. */
async function connect(): Promise<LavalinkManager> {
  const lavalink = createLavalink({
    host: "127.0.0.1",
    port: fake.port,
    password: "pw",
    client: BOT,
    // Plays Discord's part: the gateway answers a voice join with the two voice packets.
    sendToShard: (guildId, payload) => {
      voicePackets.push(payload as Record<string, unknown>);
      const d = (payload as { d: { channel_id: string | null } }).d;
      void lavalink.sendRawData({
        t: "VOICE_STATE_UPDATE",
        d: { guild_id: guildId, user_id: BOT.id, session_id: "voice-session", channel_id: d.channel_id },
      } as never);
      void lavalink.sendRawData({
        t: "VOICE_SERVER_UPDATE",
        d: { guild_id: guildId, token: "t", endpoint: "e" },
      } as never);
    },
  });
  const ready = new Promise<void>((resolve) => lavalink.nodeManager.on("connect", () => resolve()));
  await lavalink.init(BOT);
  await ready;
  await eventually(
    () => lavalink.nodeManager.leastUsedNodes()[0]?.sessionId,
    (id) => Boolean(id),
  );
  return lavalink;
}

beforeEach(async () => {
  await redis.del(RedisKeys.playerState(GUILD), RedisKeys.playerSummary(GUILD));
  fake = await startFakeLavalink({ password: "pw", catalog: CATALOG, playlists: PLAYLISTS });
  voicePackets = [];
  notices = [];
  clock = 1_000_000;
  lavalink = await connect();
  music = createMusic({
    lavalink,
    publisher: {
      ...createPlayerPublisher(redis),
      jump: async (_guildId, _revision, data) => void (await jumpSpy(data)),
    },
    epoch: "test-epoch",
    oembedTitle: async (url) => (/open\.spotify\.com\/(track|playlist)\/lemon/.test(url) ? "Lemon" : null),
    announce: async (channelId, notice) => {
      notices.push({ channelId, notice });
    },
    now: () => clock,
  });
});

afterEach(async () => {
  await lavalink.nodeManager.leastUsedNodes()[0]?.destroy?.();
  fake.stop();
});

afterAll(async () => {
  await redis.del(RedisKeys.playerState(GUILD), RedisKeys.playerSummary(GUILD));
  await redis.quit();
});

const play = (query: string) =>
  music.play({ guildId: GUILD, voiceChannelId: VOICE, textChannelId: TEXT, query, requester: dee });

describe("playing from Discord against Fake Lavalink (#100)", () => {
  test("a failing publish (Redis down) never crashes the Bot: playback goes on", async () => {
    music = createMusic({
      lavalink,
      publisher: {
        publish: () => Promise.reject(new Error("redis down")),
        gone: () => Promise.reject(new Error("redis down")),
        jump: () => Promise.reject(new Error("redis down")),
        voice: () => Promise.reject(new Error("redis down")),
      },
      announce: async () => {},
      now: () => clock,
    });
    expect(await play("lemon")).toMatchObject({ kind: "started" });
    await play("idol");
    fake.finishTrack(GUILD);
    await eventually(
      () => fake.player(GUILD)?.track?.info.title,
      (t) => t === "Idol",
    );
    expect(await music.skip(GUILD)).toEqual({ kind: "ended" });
    await Bun.sleep(50);
  });

  test("/play resolves, joins self-deafened at volume 15 and publishes a valid Player State", async () => {
    const result = await play("lemon");
    expect(result).toMatchObject({ kind: "started", track: { title: "Lemon" } });
    expect(voicePackets[0]).toMatchObject({ op: 4, d: { guild_id: GUILD, channel_id: VOICE, self_deaf: true } });
    const state = await eventually(stored, (s) => s?.current?.title === "Lemon");
    expect(state).toMatchObject({ volume: 15, paused: false, voiceChannelId: VOICE });
    expect(state?.current?.requester).toEqual(dee);
    expect(fake.player(GUILD)?.volume).toBe(15);
    // The first track of /play is announced by the command's own reply, not by a notice.
    expect(notices).toEqual([]);
  });

  test("a second /play is queued, and when the first ends the next start is announced", async () => {
    await play("lemon");
    const queued = await play("idol");
    expect(queued).toMatchObject({ kind: "queued", position: 1, track: { title: "Idol" } });
    expect((await eventually(stored, (s) => s?.queue.length === 1))?.queue[0]?.title).toBe("Idol");
    fake.finishTrack(GUILD);
    const state = await eventually(stored, (s) => s?.current?.title === "Idol");
    expect(state?.revision).toBeGreaterThan(1);
    await eventually(
      () => notices.length,
      (n) => n > 0,
    );
    expect(notices).toHaveLength(1);
    expect(notices[0]?.channelId).toBe(TEXT);
    expect(notices[0]?.notice.description).toContain("**Idol**");
  });

  test("the summary the server list reads follows the song (#207)", async () => {
    const title = async () => JSON.parse((await redis.get(RedisKeys.playerSummary(GUILD))) ?? "null")?.title;
    await play("lemon");
    await play("idol");
    expect(await eventually(title, (t) => t === "Lemon")).toBe("Lemon");
    fake.finishTrack(GUILD);
    expect(await eventually(title, (t) => t === "Idol")).toBe("Idol");
  });

  test("nothing found and unsupported platforms are reported, not played, and leave no player behind", async () => {
    expect(await play("no such song")).toEqual({ kind: "error", reason: "not-found" });
    expect(music.status(GUILD)).toBeNull();
    expect(await play("https://www.deezer.com/track/1")).toEqual({ kind: "error", reason: "unsupported" });
    expect(music.status(GUILD)).toBeNull();
    expect(fake.player(GUILD)?.track ?? null).toBeNull();
  });

  test("two /play at once: one starts, the other queues (one Guild at a time)", async () => {
    const results = await Promise.all([play("lemon"), play("idol")]);
    expect(results.map((r) => r.kind).sort()).toEqual(["queued", "started"]);
  });

  test("the state carries this process epoch, and a seek is stamped for clients (spec #103)", async () => {
    await play("lemon");
    await eventually(stored, (s) => s !== null);
    clock += 5_000;
    await music.seek(GUILD, 10_000);
    const state = await eventually(stored, (s) => s?.lastSeekAt === clock);
    expect(state?.lastSeekAt).toBe(clock);
    expect(state?.epoch).toBe("test-epoch");
  });

  test("pause toggles, seek and volume reach the node, and each change is published", async () => {
    await play("lemon");
    // lavalink-client resets `paused` when TrackStartEvent arrives, which can be after play() returns.
    await eventually(stored, (s) => s?.current?.title === "Lemon");
    expect(await music.togglePause(GUILD)).toMatchObject({ paused: true });
    expect((await eventually(stored, (s) => s?.paused === true))?.paused).toBe(true);
    expect(await music.togglePause(GUILD)).toMatchObject({ paused: false });
    await music.seek(GUILD, 30_000);
    // Saved at flush time: the position kept moving for a few ms after the seek.
    const position = fake.player(GUILD)?.position ?? 0;
    expect(position).toBeGreaterThanOrEqual(30_000);
    expect(position).toBeLessThan(31_000);
    await music.setVolume(GUILD, 80);
    expect(fake.player(GUILD)?.volume).toBe(80);
    expect((await eventually(stored, (s) => s?.volume === 80))?.volume).toBe(80);
  });

  test("a paused song stands still in all that is told or saved, though the node still reports it (#212)", async () => {
    const saved: number[] = [];
    music = createMusic({
      lavalink,
      publisher: createPlayerPublisher(redis),
      snapshots: {
        save: async (snapshot) => void saved.push(snapshot.positionMs),
        get: async () => null,
        all: async () => [],
        clear: async () => {},
      },
      announce: async () => {},
      now: () => clock,
    });
    await play("lemon");
    await eventually(stored, (s) => s?.current?.title === "Lemon");
    await music.seek(GUILD, 30_000);
    await music.togglePause(GUILD);
    // As a playerUpdate that came ten seconds ago leaves it.
    const player = lavalink.getPlayer(GUILD);
    if (!player) throw new Error("nothing plays");
    player.lastPosition = 30_000;
    player.lastPositionChange = Date.now() - 10_000;
    await music.setVolume(GUILD, 60);
    expect((await eventually(stored, (s) => s?.volume === 60))?.positionMs).toBe(30_000);
    expect(saved.at(-1)).toBe(30_000);
    expect(music.status(GUILD)?.positionMs).toBe(30_000);
  });

  test("a song that plays again right after itself is another play; a pause or a seek is not (#212)", async () => {
    await play("lemon");
    const first = await eventually(stored, (s) => s?.current?.title === "Lemon");
    expect(first?.startedAt).toBe(clock);
    const started = clock;
    clock += 60_000;
    await music.togglePause(GUILD);
    await music.togglePause(GUILD);
    await music.seek(GUILD, 10_000);
    await play("lemon");
    expect((await eventually(stored, (s) => s?.queue.length === 1))?.startedAt).toBe(started);
    fake.finishTrack(GUILD);
    const second = await eventually(stored, (s) => s?.queue.length === 0);
    expect(second?.current?.title).toBe("Lemon");
    expect((await eventually(stored, (s) => s?.startedAt === clock))?.startedAt).toBe(clock);
  });

  test("/skip on an empty queue destroys the player and removes the published state", async () => {
    await play("lemon");
    await eventually(stored, (s) => s !== null);
    expect(await music.skip(GUILD)).toEqual({ kind: "ended" });
    expect(await eventually(stored, (s) => s === null)).toBeNull();
  });

  test("a queued track older than 4 h is resolved again before it plays (spec #26)", async () => {
    await play("lemon");
    await play("idol");
    clock += 4 * 60 * 60 * 1000 + 1;
    const before = fake.searches().length;
    fake.finishTrack(GUILD);
    await eventually(stored, (s) => s?.current?.title === "Idol");
    expect(fake.searches().slice(before)).toContain("https://music.youtube.com/watch?v=idol");
  });
});

describe("web controls on the engine (#101)", () => {
  const titles = async () => (await stored())?.queue.map((t) => t.title);

  test("play-next puts the track at the head of the queue instead of the end", async () => {
    await play("lemon");
    await play("idol");
    await music.play({
      guildId: GUILD,
      voiceChannelId: VOICE,
      textChannelId: TEXT,
      query: "gurenge",
      requester: dee,
      next: true,
    });
    expect(await eventually(titles, (t) => t?.length === 2)).toEqual(["Gurenge", "Idol"]);
  });

  test("previous restarts the current track (v5 has no history)", async () => {
    await play("lemon");
    await eventually(stored, (s) => s?.current?.title === "Lemon");
    await music.seek(GUILD, 90_000);
    expect(await music.previous(GUILD)).toBe(true);
    expect(fake.player(GUILD)?.position).toBe(0);
  });

  test("loop sets a mode, and without one cycles off → track → queue → off (spec #47)", async () => {
    await play("lemon");
    expect(await music.setLoop(GUILD, "queue")).toBe("queue");
    expect(await music.setLoop(GUILD, null)).toBe("off");
    expect(await music.setLoop(GUILD, null)).toBe("track");
    expect((await eventually(stored, (s) => s?.loop === "track"))?.loop).toBe("track");
  });

  test("shuffle keeps the same tracks in the queue and bumps the revision", async () => {
    await play("lemon");
    for (const q of ["idol", "gurenge", "pretender"]) await play(q);
    const before = await eventually(stored, (s) => s?.queue.length === 3);
    expect(await music.shuffle(GUILD)).toBe(true);
    const after = await eventually(stored, (s) => (s?.revision ?? 0) > (before?.revision ?? 0));
    expect(after?.queue.map((t) => t.title).sort()).toEqual(["Gurenge", "Idol", "Pretender"]);
  });

  test("a Spotify link Lavalink cannot resolve plays by its oEmbed title instead (spec #70)", async () => {
    expect(await play("https://open.spotify.com/track/lemon")).toMatchObject({
      kind: "started",
      track: { title: "Lemon" },
    });
  });

  test("text with a source prefix reaches the node as a search, never as an address", async () => {
    for (const text of ["link:http://169.254.169.254/latest", "vk music:link:http://169.254.169.254/latest"]) {
      await play(text);
      expect(fake.searches().at(-1)).toBe(`ytmsearch: ${text}`);
    }
  });

  test("a Spotify playlist Lavalink cannot load is not found, never a song that shares its name", async () => {
    lavalink.nodeManager.leastUsedNodes()[0]?.info?.sourceManagers.push("spotify");
    expect(await play("https://open.spotify.com/playlist/lemon")).toEqual({ kind: "error", reason: "not-found" });
  });
});

describe("a Spotify link that does not load (#220)", () => {
  const LINK = "https://open.spotify.com/track/jeebmai";
  const TWIN = { title: "จีบใหม่ (Reboot)", author: "Mercury Goldfish", uri: "https://yt.test/twin", lengthMs: 246_000 };
  const NAMESAKE = { title: "จีบใหม่", author: "Somebody Else", uri: "https://yt.test/namesake", lengthMs: 180_000 };
  const RIGHT = { title: "จีบใหม่", author: "BENT KITTITAT", uri: "https://yt.test/right", lengthMs: 233_400 };
  const facts = { title: "จีบใหม่", artists: ["BENT KITTITAT"], durationMs: 233_000 };
  let node: FakeLavalink;
  let warned: string[];
  const consoleWarn = console.warn;

  /** A node with these songs, whose first `failures` loads of the link fail. */
  async function rig(
    catalog: Array<typeof RIGHT & { sourceName?: string }>,
    failures: number,
    spotifyTrack?: () => Promise<typeof facts | null>,
    sourceManagers = ["youtube", "spotify"],
  ) {
    // Its client first: one that loses its node throws in whatever test runs by then.
    await lavalink.nodeManager.leastUsedNodes()[0]?.destroy?.();
    fake.stop();
    node = await startFakeLavalink({
      password: "pw",
      catalog,
      sourceManagers,
      loadFailures: { [LINK]: failures },
    });
    fake = node;
    lavalink = await connect();
    music = createMusic({
      lavalink,
      publisher: createPlayerPublisher(redis),
      oembedTitle: async () => "จีบใหม่",
      spotifyTrack,
      announce: async () => {},
      now: () => clock,
    });
  }
  beforeEach(() => {
    warned = [];
    console.warn = (...line: unknown[]) => void warned.push(line.join(" "));
  });
  afterEach(() => {
    console.warn = consoleWarn;
  });

  test("is tried once more, and why it failed is in the log", async () => {
    await rig([TWIN, { ...RIGHT, uri: LINK, sourceName: "spotify" }], 1);
    expect(await play(LINK)).toMatchObject({ kind: "started", track: { author: "BENT KITTITAT", uri: LINK } });
    expect(warned).toEqual([`[bot] load "${LINK}": Something went wrong: Fake source answered 503`]);
  });

  test("plays the same song, not one that shares its name", async () => {
    // Named so that the search finds them too: YouTube Music does answer songs of others.
    const by = " BENT KITTITAT";
    const others = [TWIN, NAMESAKE].map((song) => ({ ...song, title: `${song.title}${by} cover`, lengthMs: 180_000 }));
    await rig([...others, RIGHT], 9, async () => facts);
    expect(await play(LINK)).toMatchObject({ kind: "started", track: { author: "BENT KITTITAT" } });
    expect(node.searches().at(-1)).toBe("ytmsearch:จีบใหม่ BENT KITTITAT");
  });

  test("on a node without Spotify, where no link loads, is not asked for twice", async () => {
    await rig([TWIN, RIGHT], 0, async () => facts, ["youtube"]);
    expect(await play(LINK)).toMatchObject({ kind: "started", track: { author: "BENT KITTITAT" } });
    expect(node.searches()).toEqual(["ytmsearch:จีบใหม่ BENT KITTITAT"]);
  });

  test("a song named after an address is not loaded from there", async () => {
    await rig([RIGHT], 9, async () => ({ ...facts, title: "https://example.com/song.mp3" }));
    expect(await play(LINK)).toEqual({ kind: "error", reason: "not-found" });
    expect(node.searches()).toEqual([LINK, LINK]);
  });

  test("a link the node knows nothing of is not asked for twice", async () => {
    await rig([RIGHT], 0, async () => facts);
    await play(LINK);
    expect(node.searches().filter((search) => search === LINK)).toHaveLength(1);
  });

  test("is not found when only its title is known and no result has exactly that title", async () => {
    await rig([TWIN], 9);
    expect(await play(LINK)).toEqual({ kind: "error", reason: "not-found" });
  });

  test("without the artist, a result with exactly that title is taken", async () => {
    await rig([TWIN, RIGHT], 9, async () => null);
    expect(await play(LINK)).toMatchObject({ kind: "started", track: { author: "BENT KITTITAT" } });
  });
});

describe("queue editing on the engine (#102)", () => {
  const titles = async () => (await stored())?.queue.map((t) => t.title);
  const uriAt = async (i: number) => (await stored())?.queue[i]?.uri ?? "";
  async function four() {
    await play("lemon");
    for (const q of ["idol", "gurenge", "pretender"]) await play(q);
    await eventually(titles, (t) => t?.length === 3);
  }

  test("move follows spec #46 (to may equal length; moving down drops before the target)", async () => {
    await four();
    expect(await music.move(GUILD, 0, 3, await uriAt(0))).toBe("ok");
    expect(await eventually(titles, (t) => t?.[2] === "Idol")).toEqual(["Gurenge", "Pretender", "Idol"]);
    expect(await music.move(GUILD, 0, 9, await uriAt(0))).toBe("invalid-index");
  });

  test("remove and clear edit the queue and bump the revision", async () => {
    await four();
    const before = (await stored())?.revision ?? 0;
    expect(await music.remove(GUILD, 1, await uriAt(1))).toBe("ok");
    expect(await eventually(titles, (t) => t?.length === 2)).toEqual(["Idol", "Pretender"]);
    expect(await music.clear(GUILD)).toBe(true);
    const after = await eventually(stored, (s) => s?.queue.length === 0);
    expect(after?.revision).toBeGreaterThan(before + 1);
  });

  test("an edit naming a track that is no longer at that index is refused as stale, untouched", async () => {
    await four();
    const idol = await uriAt(0);
    expect(await music.remove(GUILD, 1, idol)).toBe("stale");
    expect(await music.playNow(GUILD, 1, idol)).toBe("stale");
    expect(await music.move(GUILD, 1, 3, idol)).toBe("stale");
    expect(await titles()).toEqual(["Idol", "Gurenge", "Pretender"]);
  });

  test("play at a position inserts there (/playat); out of range clamps to the end (v5)", async () => {
    await play("lemon");
    await play("idol");
    await play("gurenge");
    await music.play({
      guildId: GUILD,
      voiceChannelId: VOICE,
      textChannelId: TEXT,
      query: "pretender",
      requester: dee,
      position: 1,
    });
    expect(await eventually(titles, (t) => t?.length === 3)).toEqual(["Idol", "Pretender", "Gurenge"]);
  });

  test("skipplay plays the new track now, keeps the queue, and posts no notice (spec #7, #24)", async () => {
    await play("lemon");
    await play("idol");
    const before = (await eventually(stored, (s) => s?.queue.length === 1))?.revision ?? 0;
    await music.play({
      guildId: GUILD,
      voiceChannelId: VOICE,
      textChannelId: TEXT,
      query: "gurenge",
      requester: dee,
      skipplay: true,
    });
    const state = await eventually(stored, (s) => s?.current?.title === "Gurenge");
    expect(state?.queue.map((t) => t.title)).toEqual(["Idol"]);
    // One edit, one revision (ADR-0007): the track start is the bump, not a second one before it.
    expect(state?.revision).toBe(before + 1);
    expect(notices.filter((n) => n.notice.description?.includes("Gurenge"))).toHaveLength(0);
  });

  describe("undoing a song added to the queue (#207)", () => {
    const added = async (query: string) => {
      const result = await play(query);
      if (!("undo" in result) || !result.undo) throw new Error(`nothing to undo: ${JSON.stringify(result)}`);
      return result.undo;
    };
    const queued = async () => (await stored())?.queue.map((t) => t.title);

    test("only that song goes, wherever it is by then, and once", async () => {
      await play("lemon");
      await play("idol");
      const undo = await added("idol");
      await play("gurenge");
      await music.move(GUILD, 1, 0, "https://music.youtube.com/watch?v=idol");
      await music.setLoop(GUILD, "queue");
      expect(await music.undo(GUILD, undo)).toBe("ok");
      expect(await queued()).toEqual(["Idol", "Gurenge"]);
      expect(await music.undo(GUILD, undo)).toBe("undo-gone");
      expect(await queued()).toEqual(["Idol", "Gurenge"]);
    });

    test("a playlist goes as a whole", async () => {
      await play("lemon");
      await play("idol");
      expect(await music.undo(GUILD, await added(PLAYLIST_URL))).toBe("ok");
      expect(await queued()).toEqual(["Idol"]);
    });

    test("a song that plays by then stays", async () => {
      await play("lemon");
      const undo = await added("idol");
      await music.skip(GUILD);
      await eventually(stored, (s) => s?.current?.title === "Idol");
      expect(await music.undo(GUILD, undo)).toBe("undo-gone");
      expect((await stored())?.current?.title).toBe("Idol");
    });
  });

  describe("undoing a play now (#191)", () => {
    const cutWith = async (query: string): Promise<string> => {
      const result = await music.play({
        guildId: GUILD,
        voiceChannelId: VOICE,
        textChannelId: TEXT,
        query,
        requester: dee,
        skipplay: true,
      });
      if (result.kind !== "started" || !result.undo) throw new Error(`nothing was cut: ${JSON.stringify(result)}`);
      return result.undo;
    };
    const current = (title: string) => eventually(stored, (s) => s?.current?.title === title);
    const queued = async () => (await stored())?.queue.map((t) => t.title);
    /** Lemon playing at 1:40, Idol after it. */
    const lemonAt100s = async () => {
      await play("lemon");
      await current("Lemon");
      await play("idol");
      await eventually(stored, (s) => s?.queue.length === 1);
      await music.seek(GUILD, 100_000);
    };
    const near = (positionMs: number) => {
      expect(fake.player(GUILD)?.position).toBeGreaterThanOrEqual(positionMs);
      expect(fake.player(GUILD)?.position).toBeLessThan(positionMs + 2000);
    };

    test("the cut song goes on where it was, once, and the song that cut it is gone", async () => {
      await lemonAt100s();
      const undo = await cutWith("gurenge");
      const cut = await current("Gurenge");
      expect(await music.undo(GUILD, undo)).toBe("ok");
      const back = await current("Lemon");
      near(100_000);
      expect(back?.positionMs).toBeGreaterThanOrEqual(100_000);
      expect(back?.queue.map((t) => t.title)).toEqual(["Idol"]);
      expect(back?.revision).toBe((cut?.revision ?? 0) + 1);
      expect(await music.undo(GUILD, undo)).toBe("undo-gone");
      expect((await stored())?.current?.title).toBe("Lemon");
    });

    test("with the queue looping, the cut song is in the queue once before undo and not after it", async () => {
      await lemonAt100s();
      await music.setLoop(GUILD, "queue");
      const undo = await cutWith("gurenge");
      await current("Gurenge");
      expect(await queued()).toEqual(["Idol", "Lemon"]);
      expect(await music.undo(GUILD, undo)).toBe("ok");
      await current("Lemon");
      expect(await queued()).toEqual(["Idol"]);
      near(100_000);
    });

    test("loop turned off in between does not leave the cut song queued", async () => {
      await lemonAt100s();
      await music.setLoop(GUILD, "queue");
      const undo = await cutWith("gurenge");
      await current("Gurenge");
      await music.setLoop(GUILD, "off");
      expect(await music.undo(GUILD, undo)).toBe("ok");
      await current("Lemon");
      expect(await queued()).toEqual(["Idol"]);
    });

    test("it is refused once the queue changed, and nothing moves", async () => {
      await lemonAt100s();
      const undo = await cutWith("gurenge");
      await current("Gurenge");
      await play("pretender");
      expect(await music.undo(GUILD, undo)).toBe("undo-changed");
      await eventually(stored, (s) => s?.queue.length === 2);
      expect((await stored())?.current?.title).toBe("Gurenge");
      expect(await queued()).toEqual(["Idol", "Pretender"]);
      await music.skip(GUILD);
      await current("Idol");
      expect(await music.undo(GUILD, undo)).toBe("undo-changed");
    });

    test("only the latest play now can be undone, by the id it was given", async () => {
      await lemonAt100s();
      const first = await cutWith("gurenge");
      await current("Gurenge");
      const second = await cutWith("pretender");
      await current("Pretender");
      expect(await music.undo(GUILD, first)).toBe("undo-gone");
      expect(await music.undo(GUILD, "guess")).toBe("undo-gone");
      expect(await music.undo(GUILD, second)).toBe("ok");
      await current("Gurenge");
    });

    test("it is refused when the Player is gone, a new one included", async () => {
      await lemonAt100s();
      const undo = await cutWith("gurenge");
      await current("Gurenge");
      await music.leave(GUILD);
      expect(await music.undo(GUILD, undo)).toBe("undo-gone");
      await play("lemon");
      expect(await music.undo(GUILD, undo)).toBe("undo-gone");
    });

    describe("when the song that cut cannot be loaded", () => {
      /** Lemon at 1:40, nothing after it; Gurenge cuts it and fails. */
      const aloneThenFailed = async (mode?: () => Promise<unknown>) => {
        await play("lemon");
        await current("Lemon");
        await mode?.();
        await music.seek(GUILD, 100_000);
        const undo = await cutWith("gurenge");
        await current("Gurenge");
        fake.failTrack(GUILD);
        return undo;
      };

      test.each([false, true])("nothing queued: the cut song goes on by itself (24/7: %p)", async (stay) => {
        const undo = await aloneThenFailed(async () => stay && music.setTwentyFourSeven(GUILD));
        const back = await current("Lemon");
        expect(back?.current?.title).toBe("Lemon");
        near(100_000);
        // It is back already, so there is nothing left to undo.
        expect(await music.undo(GUILD, undo)).toBe("undo-gone");
        // Once only: when it cannot be loaded either, the queue ends as always.
        fake.failTrack(GUILD);
        if (stay) expect((await eventually(stored, (s) => s?.current === null))?.current).toBeNull();
        else expect(await eventually(stored, (s) => s === null)).toBeNull();
      });

      test("songs queued: the next one plays, and undo still brings the cut song back", async () => {
        await lemonAt100s();
        const undo = await cutWith("gurenge");
        await current("Gurenge");
        fake.failTrack(GUILD);
        await current("Idol");
        expect(await music.undo(GUILD, undo)).toBe("ok");
        await current("Lemon");
        expect(await queued()).toEqual(["Idol"]);
        near(100_000);
        expect(await music.undo(GUILD, undo)).toBe("undo-gone");
      });

      test("the queue looping: the failed song leaves it, and the cut song is not in it twice", async () => {
        await lemonAt100s();
        await music.setLoop(GUILD, "queue");
        const undo = await cutWith("gurenge");
        await current("Gurenge");
        fake.failTrack(GUILD);
        await current("Idol");
        expect(await queued()).toEqual(["Lemon", "Gurenge"]);
        expect(await music.undo(GUILD, undo)).toBe("ok");
        await current("Lemon");
        expect(await queued()).toEqual(["Idol"]);
        near(100_000);
      });

      test("the cut song looping alone starts over; undo puts it where it was", async () => {
        const undo = await aloneThenFailed(() => music.setLoop(GUILD, "queue"));
        await eventually(queued, (q) => q?.[0] === "Gurenge");
        expect((await stored())?.current?.title).toBe("Lemon");
        expect(await music.undo(GUILD, undo)).toBe("ok");
        await eventually(queued, (q) => q?.length === 0);
        expect((await stored())?.current?.title).toBe("Lemon");
        expect(await queued()).toEqual([]);
        near(100_000);
      });

      test("a song that has played to its end and repeats no longer brings the cut song back", async () => {
        await play("lemon");
        await current("Lemon");
        await cutWith("gurenge");
        await current("Gurenge");
        await music.setLoop(GUILD, "track");
        fake.finishTrack(GUILD);
        await Bun.sleep(100);
        expect((await stored())?.current?.title).toBe("Gurenge");
        fake.failTrack(GUILD);
        expect(await eventually(stored, (s) => s === null)).toBeNull();
      });

      test("it is still refused once somebody changed the queue or skipped", async () => {
        await lemonAt100s();
        await play("lemon");
        await eventually(stored, (s) => s?.queue.length === 2);
        const undo = await cutWith("gurenge");
        await current("Gurenge");
        fake.failTrack(GUILD);
        await current("Idol");
        await play("pretender");
        expect(await music.undo(GUILD, undo)).toBe("undo-changed");
        await music.remove(GUILD, 1, CATALOG[3]?.uri ?? "");
        await music.skip(GUILD);
        await current("Lemon");
        expect(await music.undo(GUILD, undo)).toBe("undo-changed");
      });
    });

    test("nothing playing: play now starts the song, and there is nothing to undo", async () => {
      const result = await music.play({
        guildId: GUILD,
        voiceChannelId: VOICE,
        textChannelId: TEXT,
        query: "lemon",
        requester: dee,
        skipplay: true,
      });
      expect(result).toMatchObject({ kind: "started", track: { title: "Lemon" } });
      expect(result).not.toHaveProperty("undo");
    });

    test("time spent paused is not counted into the position", async () => {
      await lemonAt100s();
      await music.togglePause(GUILD);
      // Lavalink reports a paused Player every 5 s; the last report was 4 s ago.
      const player = lavalink.getPlayer(GUILD);
      if (player) player.lastPositionChange = Date.now() - 4000;
      const undo = await cutWith("gurenge");
      await current("Gurenge");
      expect(await music.undo(GUILD, undo)).toBe("ok");
      await current("Lemon");
      near(100_000);
      expect(fake.player(GUILD)?.paused).toBe(false);
    });

    test("late pictures do not count as a change; the cut song is no new play, notice or fresh search", async () => {
      lavalink.removeAllListeners();
      const plays: Array<[string, boolean]> = [];
      music = createMusic({
        lavalink,
        publisher: createPlayerPublisher(redis),
        announce: async (channelId, notice) => {
          notices.push({ channelId, notice });
        },
        now: () => clock,
        artwork: {
          trackArt: async () => {
            await Bun.sleep(50);
            return "https://img.test/art.png";
          },
          playlistArt: async () => null,
          icon: async () => "https://img.test/icon.png",
        },
        history: {
          trackStarted: (_guildId, track, _voice, recovered) => void plays.push([track.title, recovered]),
          playerGone: () => {},
        },
      });
      await lemonAt100s();
      // Past the age at which a song starting is resolved again, from the start (spec #26).
      clock += 5 * 60 * 60 * 1000;
      const undo = await cutWith("gurenge");
      await eventually(
        stored,
        (s) => s?.current?.artworkUrl === "https://img.test/art.png" && s.current.title === "Gurenge",
      );
      const [searches, said] = [fake.searches().length, notices.length];
      expect(await music.undo(GUILD, undo)).toBe("ok");
      await current("Lemon");
      await eventually(
        () => plays.length,
        (n) => n === 3,
      );
      expect(plays).toEqual([
        ["Lemon", false],
        ["Gurenge", false],
        ["Lemon", true],
      ]);
      expect(fake.searches()).toHaveLength(searches);
      expect(notices).toHaveLength(said);
      near(100_000);
    });
  });

  test("a queue that moves while the jump is announced costs no other song (#211)", async () => {
    await four();
    jumpSpy = async () => {
      jumpSpy = () => {};
      expect(await music.remove(GUILD, 0, await uriAt(0))).toBe("ok");
    };
    expect(await music.playNow(GUILD, 1, await uriAt(1))).toBe("stale");
    expect(music.status(GUILD)?.current?.title).toBe("Lemon");
    expect(music.status(GUILD)?.queue.map((t) => t.title)).toEqual(["Gurenge", "Pretender"]);
  });

  test("play-now announces the jump first, then plays it and keeps the rest in order (spec #39)", async () => {
    await four();
    const order: string[] = [];
    const jumped = new Promise<void>((resolve) => {
      jumpSpy = (data) => {
        order.push(`jump:${data.title}`);
        resolve();
      };
    });
    const before = (await stored())?.revision ?? 0;
    expect(await music.playNow(GUILD, 2, await uriAt(2))).toBe("ok");
    await jumped;
    const state = await eventually(stored, (s) => s?.current?.title === "Pretender");
    order.push(`now:${state?.current?.title}`);
    expect(order).toEqual(["jump:Pretender", "now:Pretender"]);
    expect(state?.queue.map((t) => t.title)).toEqual(["Idol", "Gurenge"]);
    expect(state?.revision).toBe(before + 1);
    expect(notices.filter((n) => n.notice.description?.includes("Pretender"))).toHaveLength(0);
  });
});

describe("queue end and 24/7 (#103, spec #10, #27)", () => {
  test("with 24/7 off, the queue ending leaves voice and the Player is gone", async () => {
    await play("lemon");
    await eventually(stored, (s) => s?.current?.title === "Lemon");
    fake.finishTrack(GUILD);
    expect(
      await eventually(
        () => lavalink.getPlayer(GUILD),
        (p) => !p,
      ),
    ).toBeFalsy();
    expect(await eventually(stored, (s) => s === null)).toBeNull();
  });

  test("with 24/7 on, the queue ending keeps an Idle Player that still shows on the Dashboard", async () => {
    await play("lemon");
    expect(await music.setTwentyFourSeven(GUILD)).toBe(true);
    expect((await eventually(stored, (s) => s?.twentyFourSeven === true))?.twentyFourSeven).toBe(true);
    fake.finishTrack(GUILD);
    const idle = await eventually(stored, (s) => s?.current === null);
    expect(idle).toMatchObject({ current: null, queue: [], twentyFourSeven: true, voiceChannelId: VOICE });
    expect(lavalink.getPlayer(GUILD)).toBeTruthy();
    expect(music.status(GUILD)).toMatchObject({ current: null, twentyFourSeven: true });
  });

  test("/skip on the last track leaves unless 24/7 is on (spec #10)", async () => {
    await play("lemon");
    expect(await music.skip(GUILD)).toEqual({ kind: "ended" });
    expect(
      await eventually(
        () => lavalink.getPlayer(GUILD),
        (p) => !p,
      ),
    ).toBeFalsy();

    await play("idol");
    await music.setTwentyFourSeven(GUILD);
    expect(await music.skip(GUILD)).toEqual({ kind: "ended" });
    expect(await eventually(stored, (s) => s?.current === null)).toMatchObject({ twentyFourSeven: true });
    expect(lavalink.getPlayer(GUILD)).toBeTruthy();
  });

  test("a track played on an Idle Player starts it again", async () => {
    await play("lemon");
    await music.setTwentyFourSeven(GUILD);
    fake.finishTrack(GUILD);
    await eventually(stored, (s) => s?.current === null);
    expect(await play("idol")).toMatchObject({ kind: "started" });
    expect((await eventually(stored, (s) => s?.current?.title === "Idol"))?.current?.title).toBe("Idol");
  });
});

describe("Queue Recovery after a restart (#103, spec #21, #35, #123)", () => {
  const dirs: string[] = [];
  afterEach(async () => {
    for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
  });
  async function snapshotsDir() {
    const dir = await mkdtemp(join(tmpdir(), "narze-recovery-"));
    dirs.push(dir);
    return createSnapshotStore(dir);
  }
  const engine = (
    manager: LavalinkManager,
    snapshots: ReturnType<typeof createSnapshotStore>,
    seen: PlayerState[] = [],
  ) =>
    createMusic({
      lavalink: manager,
      publisher: {
        ...createPlayerPublisher(redis),
        publish: async (state) => {
          seen.push(state);
          await createPlayerPublisher(redis).publish(state);
        },
      },
      snapshots,
      announce: async (channelId, notice) => {
        notices.push({ channelId, notice });
      },
      now: () => clock,
    });

  test("a restored track is marked recovered for history; a snapshot recovery gives up on ends its session (#108 review)", async () => {
    const snapshots = await snapshotsDir();
    music = engine(lavalink, snapshots);
    await play("lemon");
    await eventually(stored, (s) => s?.current?.title === "Lemon");
    await music.flush();
    lavalink.removeAllListeners();
    await lavalink.nodeManager.leastUsedNodes()[0]?.destroy?.();

    const heard: string[] = [];
    lavalink = await connect();
    music = createMusic({
      lavalink,
      publisher: createPlayerPublisher(redis),
      snapshots,
      announce: async () => {},
      now: () => clock,
      history: {
        trackStarted: (_g, track, _v, recovered) => heard.push(`${track.title} recovered=${recovered}`),
        playerGone: (guildId) => heard.push(`gone ${guildId}`),
      },
    });
    expect(await music.recover()).toBe(1);
    await eventually(
      () => heard.length,
      (n) => n > 0,
    );
    expect(heard[0]).toBe("Lemon recovered=true");
    await play("idol");
    fake.finishTrack(GUILD);
    await eventually(
      () => heard.length,
      (n) => n > 1,
    );
    expect(heard[1]).toBe("Idol recovered=false");

    // A snapshot whose Guild is gone is dropped: its session must end, not stay Live.
    await music.flush();
    lavalink.removeAllListeners();
    await lavalink.nodeManager.leastUsedNodes()[0]?.destroy?.();
    lavalink = await connect();
    const gone: string[] = [];
    music = createMusic({
      lavalink,
      publisher: createPlayerPublisher(redis),
      snapshots,
      announce: async () => {},
      now: () => clock,
      history: { trackStarted: () => {}, playerGone: (guildId) => gone.push(guildId) },
    });
    expect(await music.recover(() => false)).toBe(0);
    expect(gone).toEqual([GUILD]);
  });

  test("a Player that leaves while Queue Recovery looks round does not come back (#213)", async () => {
    const snapshots = await snapshotsDir();
    let left = async () => {};
    music = engine(lavalink, {
      ...snapshots,
      all: async () => {
        const found = await snapshots.all();
        await left();
        return found;
      },
    });
    await play("lemon");
    await music.flush();
    left = async () => {
      expect(await music.leave(GUILD)).toBe(true);
    };
    expect(await music.recover()).toBe(0);
    expect(lavalink.getPlayer(GUILD)).toBeUndefined();
    expect(await snapshots.all()).toEqual([]);

    // Nor one that is still leaving: the library says so only when the node has answered.
    left = async () => {};
    await play("lemon");
    await music.flush();
    const node = lavalink.getPlayer(GUILD)?.node;
    if (!node) throw new Error("nothing plays");
    let answer = () => {};
    const answered = new Promise<void>((done) => {
      answer = done;
    });
    const destroyPlayer = node.destroyPlayer.bind(node);
    node.destroyPlayer = async (guildId) => {
      await answered;
      return destroyPlayer(guildId);
    };
    const leaving = music.leave(GUILD);
    await eventually(
      async () => lavalink.getPlayer(GUILD),
      (player) => player === undefined,
    );
    expect(await music.recover()).toBe(0);
    answer();
    expect(await leaving).toBe(true);
    expect(lavalink.getPlayer(GUILD)).toBeUndefined();
    expect(await snapshots.get(GUILD)).toBeNull();
    // The next song is not held up by it.
    expect(await play("idol")).toMatchObject({ kind: "started" });
  });

  test("a song that only waited in the Queue before a restart is a new play for history (#212)", async () => {
    const snapshots = await snapshotsDir();
    music = engine(lavalink, snapshots);
    await play("lemon");
    await play("idol");
    await eventually(stored, (s) => s?.queue.length === 1);
    await music.flush();
    lavalink.removeAllListeners();
    await lavalink.nodeManager.leastUsedNodes()[0]?.destroy?.();
    const saved = await snapshots.get(GUILD);
    if (!saved) throw new Error("no snapshot");
    await snapshots.save({ ...saved, current: null, positionMs: 0 });

    const heard: string[] = [];
    lavalink = await connect();
    music = createMusic({
      lavalink,
      publisher: createPlayerPublisher(redis),
      snapshots,
      announce: async () => {},
      now: () => clock,
      history: {
        trackStarted: (_g, track, _v, recovered) => heard.push(`${track.title} recovered=${recovered}`),
        playerGone: () => {},
      },
    });
    expect(await music.recover()).toBe(1);
    await eventually(
      () => heard.length,
      (n) => n > 0,
    );
    expect(heard).toEqual(["Idol recovered=false"]);
  });

  test("a restarted Bot restores the queue, current track, position and 24/7", async () => {
    const snapshots = await snapshotsDir();
    music = engine(lavalink, snapshots);
    await play("lemon");
    await play("idol");
    await play("gurenge");
    await eventually(stored, (s) => s?.queue.length === 2);
    await music.seek(GUILD, 30_000);
    await music.setTwentyFourSeven(GUILD);
    await music.flush();

    // The process dies: nothing it registered runs again, and its Lavalink session ends.
    lavalink.removeAllListeners();
    await lavalink.nodeManager.leastUsedNodes()[0]?.destroy?.();
    notices = [];

    const seen: PlayerState[] = [];
    lavalink = await connect();
    music = engine(lavalink, snapshots, seen);
    expect(await music.recover()).toBe(1);

    const state = await eventually(stored, (s) => s?.current?.title === "Lemon" && !s.recovering);
    expect(state).toMatchObject({ twentyFourSeven: true, voiceChannelId: VOICE });
    expect(state?.queue.map((t) => t.title)).toEqual(["Idol", "Gurenge"]);
    // Saved at flush time: the position kept moving for a few ms after the seek.
    const position = fake.player(GUILD)?.position ?? 0;
    expect(position).toBeGreaterThanOrEqual(30_000);
    expect(position).toBeLessThan(31_000);
    expect(seen.some((s) => s.recovering === true)).toBe(true);
    expect(notices).toHaveLength(1);
    expect(notices[0]?.channelId).toBe(TEXT);
    expect(notices[0]?.notice.description).toContain("กู้คิวเพลง");
  });

  test("a silent console session stays silent after a restart: no recovery notice (#112)", async () => {
    const snapshots = await snapshotsDir();
    music = engine(lavalink, snapshots);
    await music.play({
      guildId: GUILD,
      voiceChannelId: VOICE,
      textChannelId: TEXT,
      query: "lemon",
      requester: dee,
      silent: true,
    });
    await eventually(stored, (s) => s?.current?.title === "Lemon");
    await music.flush();
    lavalink.removeAllListeners();
    await lavalink.nodeManager.leastUsedNodes()[0]?.destroy?.();
    notices = [];

    lavalink = await connect();
    music = engine(lavalink, snapshots);
    expect(await music.recover()).toBe(1);
    await eventually(stored, (s) => s?.current?.title === "Lemon" && !s.recovering);
    await play("idol");
    fake.finishTrack(GUILD);
    await eventually(stored, (s) => s?.current?.title === "Idol");
    await Bun.sleep(200);
    expect(notices).toEqual([]);
  });

  test("a Lavalink failure that destroys the Player keeps its snapshot; /leave clears it", async () => {
    const snapshots = await snapshotsDir();
    music = engine(lavalink, snapshots);
    await play("lemon");
    await eventually(
      async () => (await snapshots.all()).length,
      (n) => n === 1,
    );
    await lavalink.getPlayer(GUILD)?.destroy("NodeReconnectFail");
    await Bun.sleep(30);
    expect((await snapshots.all()).length).toBe(1);

    await play("idol");
    await music.leave(GUILD);
    expect(
      await eventually(
        async () => (await snapshots.all()).length,
        (n) => n === 0,
      ),
    ).toBe(0);
  });

  test("restoring never overwrites the snapshot with an empty current; a missing current plays the queue", async () => {
    const snapshots = await snapshotsDir();
    const written: Array<{ current: unknown; queue: unknown[] }> = [];
    const watched = {
      ...snapshots,
      save: async (s: Parameters<typeof snapshots.save>[0]) => {
        written.push(s);
        await snapshots.save(s);
      },
    };
    music = engine(lavalink, snapshots);
    await play("lemon");
    await play("idol");
    await music.flush();
    lavalink.removeAllListeners();
    await lavalink.nodeManager.leastUsedNodes()[0]?.destroy?.();
    lavalink = await connect();
    music = engine(lavalink, watched);
    await music.recover();
    await eventually(stored, (s) => s?.current?.title === "Lemon" && !s.recovering);
    expect(written.length).toBeGreaterThan(0);
    expect(written.every((s) => s.current !== null)).toBe(true);

    // A crash after the old bug wrote current: null — the queue's head plays instead of idling forever.
    const [snap] = await snapshots.all();
    if (!snap) throw new Error("no snapshot");
    await snapshots.save({ ...snap, current: null, positionMs: 0 });
    lavalink.removeAllListeners();
    await lavalink.nodeManager.leastUsedNodes()[0]?.destroy?.();
    lavalink = await connect();
    music = engine(lavalink, snapshots);
    expect(await music.recover()).toBe(1);
    expect(
      await eventually(
        () => fake.player(GUILD)?.track?.info.title,
        (t) => t === "Idol",
      ),
    ).toBe("Idol");
  });

  test("a /play that arrives while a Player is being restored waits for the restore", async () => {
    const snapshots = await snapshotsDir();
    music = engine(lavalink, snapshots);
    await play("lemon");
    await play("idol");
    await music.flush();
    lavalink.removeAllListeners();
    await lavalink.nodeManager.leastUsedNodes()[0]?.destroy?.();
    lavalink = await connect();
    music = engine(lavalink, snapshots);
    const recovering = music.recover();
    await eventually(() => lavalink.getPlayer(GUILD), Boolean);
    await play("pretender");
    expect(await recovering).toBe(1);
    const state = await eventually(stored, (s) => s?.current?.title === "Lemon" && s.queue.length === 2);
    expect(state?.queue.map((t) => t.title)).toEqual(["Idol", "Pretender"]);
  });

  test("Standalone Mode: with nothing to publish to, the Bot still plays and recovers (ADR-0003)", async () => {
    const snapshots = await snapshotsDir();
    const silent = { publish: async () => {}, gone: async () => {}, jump: async () => {}, voice: async () => {} };
    const standalone = (manager: LavalinkManager) =>
      createMusic({ lavalink: manager, publisher: silent, snapshots, announce: async () => {}, now: () => clock });
    music = standalone(lavalink);
    expect(await play("lemon")).toMatchObject({ kind: "started" });
    await play("idol");
    await music.flush();
    lavalink.removeAllListeners();
    await lavalink.nodeManager.leastUsedNodes()[0]?.destroy?.();

    lavalink = await connect();
    music = standalone(lavalink);
    expect(await music.recover()).toBe(1);
    expect(
      await eventually(
        () => fake.player(GUILD)?.track?.info.title,
        (t) => t === "Lemon",
      ),
    ).toBe("Lemon");
    expect(music.status(GUILD)?.queue.map((t) => t.title)).toEqual(["Idol"]);
  });

  test("the snapshot is cleared when the queue ends without 24/7, and a Guild left behind is skipped", async () => {
    const snapshots = await snapshotsDir();
    music = engine(lavalink, snapshots);
    await play("lemon");
    await eventually(
      async () => (await snapshots.all()).length,
      (n) => n === 1,
    );
    fake.finishTrack(GUILD);
    expect(
      await eventually(
        async () => (await snapshots.all()).length,
        (n) => n === 0,
      ),
    ).toBe(0);

    await play("idol");
    await music.flush();
    lavalink.removeAllListeners();
    await lavalink.nodeManager.leastUsedNodes()[0]?.destroy?.();
    lavalink = await connect();
    music = engine(lavalink, snapshots);
    expect(await music.recover(() => false)).toBe(0);
    expect(await snapshots.all()).toEqual([]);
    expect(lavalink.getPlayer(GUILD)).toBeFalsy();
  });
});

describe("voice-drop recovery (#103, spec #28)", () => {
  let events: Array<{ type: string; data: Record<string, unknown> }>;
  beforeEach(() => {
    events = [];
    music = createMusic({
      lavalink,
      publisher: {
        ...createPlayerPublisher(redis),
        voice: async (_guildId, type, data) => {
          events.push({ type, data });
        },
      },
      announce: async () => {},
      now: () => clock,
      voiceRetryMs: [0, 0],
    });
  });
  const reconnected = () => eventually(() => events.find((e) => e.type === GuildEventTypes.voiceReconnected), Boolean);

  async function playingAt(positionMs: number) {
    await play("lemon");
    await eventually(stored, (s) => s?.current?.title === "Lemon");
    await music.seek(GUILD, positionMs);
  }

  for (const code of [4006, 4009, 4014, 4015]) {
    test(`code ${code} reconnects and resumes where it was`, async () => {
      await playingAt(40_000);
      const joins = voicePackets.length;
      fake.closeVoice(GUILD, code, false);
      // The stream restarted on Lavalink's side; only the seek back puts it where it was.
      const lost = fake.player(GUILD);
      if (lost) lost.position = 0;
      expect((await reconnected())?.data).toMatchObject({ resumed: true });
      expect(events[0]).toMatchObject({
        type: GuildEventTypes.voiceDisconnect,
        data: { code, byRemote: false, recovering: true },
      });
      expect(voicePackets.length).toBeGreaterThan(joins);
      expect(fake.player(GUILD)?.position).toBeGreaterThanOrEqual(40_000);
      expect(fake.player(GUILD)?.paused).toBe(false);
    });
  }

  test("a close by Discord's side reconnects whatever the code; other codes are left alone", async () => {
    await playingAt(10_000);
    fake.closeVoice(GUILD, 4000, true);
    expect(await reconnected()).toBeTruthy();

    events = [];
    const joins = voicePackets.length;
    fake.closeVoice(GUILD, 1000, false);
    await eventually(
      () => events.length,
      (n) => n > 0,
    );
    await Bun.sleep(50);
    expect(events).toEqual([
      { type: GuildEventTypes.voiceDisconnect, data: expect.objectContaining({ code: 1000, recovering: false }) },
    ]);
    expect(voicePackets.length).toBe(joins);
  });

  const slow = () => {
    // One engine per Lavalink manager, as in the Bot: those from beforeEach stop listening.
    lavalink.removeAllListeners();
    return createMusic({
      lavalink,
      publisher: {
        ...createPlayerPublisher(redis),
        voice: async (_guildId, type, data) => {
          events.push({ type, data });
        },
      },
      announce: async () => {},
      now: () => clock,
      // Wide enough for what the tests do meanwhile, also on a busy machine.
      voiceRetryMs: [300, 0],
    });
  };

  test("a track skipped while reconnecting is not sought to the old track's position", async () => {
    music = slow();
    await playingAt(40_000);
    await play("idol");
    fake.closeVoice(GUILD, 4006, false);
    await music.skip(GUILD);
    await eventually(
      () => fake.player(GUILD)?.track?.info.title,
      (t) => t === "Idol",
    );
    expect((await reconnected())?.data).toMatchObject({ resumed: false });
    expect(fake.player(GUILD)?.position ?? 0).toBeLessThan(40_000);
  });

  const dropped = () => eventually(() => events.length, Boolean);

  test("a pause while reconnecting holds, at the place where the voice dropped (#216)", async () => {
    music = slow();
    await playingAt(40_000);
    fake.closeVoice(GUILD, 4006, false);
    await dropped();
    await Bun.sleep(30);
    await music.togglePause(GUILD, true);
    const lost = fake.player(GUILD);
    if (lost) lost.position = 0;
    await reconnected();
    expect(fake.player(GUILD)?.paused).toBe(true);
    expect(fake.player(GUILD)?.position).toBeGreaterThanOrEqual(40_000);
    // The Dashboard shows where the node stands, not where the song was when it was paused.
    expect(await stored()).toMatchObject({ paused: true, positionMs: Math.round(fake.player(GUILD)?.position ?? 0) });
  });

  test("a song that was paused at the drop keeps a seek and a resume made while reconnecting (#216)", async () => {
    music = slow();
    await playingAt(40_000);
    await music.togglePause(GUILD, true);
    fake.closeVoice(GUILD, 4006, false);
    await dropped();
    await music.seek(GUILD, 90_000);
    await music.togglePause(GUILD, false);
    const lost = fake.player(GUILD);
    if (lost) lost.position = 0;
    expect((await reconnected())?.data).toMatchObject({ resumed: true });
    expect(fake.player(GUILD)?.paused).toBe(false);
    expect(fake.player(GUILD)?.position).toBeGreaterThanOrEqual(90_000);
  });

  test("a skip to another copy of the song while reconnecting starts it from the beginning (#216)", async () => {
    music = slow();
    await playingAt(40_000);
    await play("lemon");
    fake.closeVoice(GUILD, 4006, false);
    await dropped();
    await music.skip(GUILD);
    expect((await reconnected())?.data).toMatchObject({ resumed: false });
    expect(fake.player(GUILD)?.position ?? 0).toBeLessThan(40_000);
  });

  test("a seek in the song that was skipped to while reconnecting holds (#216)", async () => {
    music = slow();
    await playingAt(40_000);
    await play("idol");
    fake.closeVoice(GUILD, 4006, false);
    await dropped();
    await music.skip(GUILD);
    await eventually(stored, (s) => s?.current?.title === "Idol");
    await music.seek(GUILD, 90_000);
    const lost = fake.player(GUILD);
    if (lost) lost.position = 0;
    clock += 1500;
    await reconnected();
    expect(fake.player(GUILD)?.position).toBeGreaterThanOrEqual(90_000);
    // The Dashboard's clock ran on without the song: it starts again where the node stands.
    expect((await stored())?.syncedAt).toBe(clock);
  });

  test("a song that an undo brings back while reconnecting goes on where it was cut (#216)", async () => {
    music = slow();
    await playingAt(60_000);
    const cut = await music.play({
      guildId: GUILD,
      voiceChannelId: VOICE,
      textChannelId: TEXT,
      query: "idol",
      requester: dee,
      skipplay: true,
    });
    if (!("undo" in cut) || !cut.undo) throw new Error("nothing to undo");
    await eventually(stored, (s) => s?.current?.title === "Idol");
    fake.closeVoice(GUILD, 4006, false);
    await dropped();
    expect(await music.undo(GUILD, cut.undo)).toBe("ok");
    await eventually(stored, (s) => s?.current?.title === "Lemon");
    const lost = fake.player(GUILD);
    if (lost) lost.position = 0;
    await reconnected();
    expect(fake.player(GUILD)?.position).toBeGreaterThanOrEqual(60_000);
  });

  test("a live stream, which has no place to go back to, still counts as reconnected (#216)", async () => {
    music = slow();
    await playingAt(40_000);
    const song = lavalink.getPlayer(GUILD)?.queue.current;
    if (song) Object.assign(song.info, { isStream: true, isSeekable: false });
    fake.closeVoice(GUILD, 4006, false);
    expect((await reconnected())?.data).toMatchObject({ resumed: true });
    expect(events.map((e) => e.type)).not.toContain(GuildEventTypes.voiceReconnectFailed);
  });

  test("a seek while reconnecting holds (#216)", async () => {
    music = slow();
    await playingAt(40_000);
    fake.closeVoice(GUILD, 4006, false);
    await dropped();
    await music.seek(GUILD, 90_000);
    const lost = fake.player(GUILD);
    if (lost) lost.position = 0;
    expect((await reconnected())?.data).toMatchObject({ resumed: true, positionMs: 90_000 });
    expect(fake.player(GUILD)?.position).toBeGreaterThanOrEqual(90_000);
  });

  test("a restart of the song while reconnecting holds (#216)", async () => {
    music = slow();
    await playingAt(40_000);
    fake.closeVoice(GUILD, 4006, false);
    await dropped();
    await music.previous(GUILD);
    await reconnected();
    expect(fake.player(GUILD)?.position ?? 0).toBeLessThan(40_000);
  });

  test("a Player that leaves while reconnecting ends the drop as failed, without its error text", async () => {
    music = slow();
    await playingAt(10_000);
    fake.closeVoice(GUILD, 4006, false);
    await eventually(
      () => events.length,
      (n) => n > 0,
    );
    await music.leave(GUILD);
    const failed = await eventually(() => events.find((e) => e.type === GuildEventTypes.voiceReconnectFailed), Boolean);
    expect(failed?.data).toEqual({ error: "player-gone" });
  });

  test("a second drop while reconnecting does not start a second reconnect", async () => {
    music = slow();
    await playingAt(10_000);
    fake.closeVoice(GUILD, 4006, false);
    fake.closeVoice(GUILD, 4006, false);
    await reconnected();
    await Bun.sleep(100);
    expect(events.filter((e) => e.type === GuildEventTypes.voiceReconnected)).toHaveLength(1);
  });

  test("a paused Player reconnects and stays paused", async () => {
    await playingAt(20_000);
    await music.togglePause(GUILD);
    fake.closeVoice(GUILD, 4006, false);
    expect((await reconnected())?.data).toMatchObject({ resumed: false });
    expect(fake.player(GUILD)?.paused).toBe(true);
  });
});

describe("playlists (#104, spec #3, #4, #65, #66)", () => {
  test("a playlist from idle plays its first track and queues the rest, each carrying the playlist", async () => {
    const result = await play(PLAYLIST_URL);
    expect(result).toMatchObject({
      kind: "playlist",
      started: true,
      playlist: { name: "Anime Hits", url: PLAYLIST_URL, count: 3, durationMs: 213_000 + 239_000 + 326_000 },
    });
    const state = await eventually(stored, (s) => s?.current?.title === "Idol" && s.queue.length === 2);
    expect(state?.current?.playlist).toEqual({ name: "Anime Hits", url: PLAYLIST_URL, index: 1, total: 3 });
    expect(state?.queue.map((t) => [t.title, t.playlist?.index])).toEqual([
      ["Gurenge", 2],
      ["Pretender", 3],
    ]);
  });

  test("a YouTube Mix is a radio station, and its link is kept as given (spec #65)", async () => {
    const result = await play(MIX_URL);
    expect(result).toMatchObject({ kind: "playlist", playlist: { name: "สถานีวิทยุLemon", url: MIX_URL } });
  });

  test("while playing, a playlist goes to the end, or to the head with play-next", async () => {
    await play("pretender");
    await eventually(stored, (s) => s?.current?.title === "Pretender");
    expect(await play(PLAYLIST_URL)).toMatchObject({ kind: "playlist", started: false, firstPosition: 1 });
    await music.play({
      guildId: GUILD,
      voiceChannelId: VOICE,
      textChannelId: TEXT,
      query: MIX_URL,
      requester: dee,
      next: true,
    });
    const state = await eventually(stored, (s) => s?.queue.length === 5);
    expect(state?.queue.map((t) => t.title)).toEqual(["Lemon", "Idol", "Idol", "Gurenge", "Pretender"]);
  });
});

describe("artwork and the author icon on the engine (#104, spec #62–#68)", () => {
  const art = (usePlaylistUrl = false) => {
    // One engine per Lavalink manager, as in the Bot: the one from beforeEach stops listening.
    for (const event of ["trackStart", "queueEnd", "playerDestroy", "playerSocketClosed"] as const) {
      lavalink.removeAllListeners(event);
    }
    music = createMusic({
      lavalink,
      publisher: createPlayerPublisher(redis),
      announce: async (channelId, notice) => {
        notices.push({ channelId, notice });
      },
      now: () => clock,
      artwork: {
        trackArt: async (t) => `https://art.test/${t.info.title}.jpg`,
        playlistArt: async () => "https://art.test/list.jpg",
        icon: async (t) => `https://icon.test/${t?.author ?? "none"}`,
      },
      usePlaylistUrl,
    });
  };

  test("a played track shows its resolved artwork, and the notice its icon", async () => {
    art();
    await play("lemon");
    await eventually(stored, (s) => s?.current?.title === "Lemon");
    await play("idol");
    expect(
      (await eventually(stored, (s) => s?.queue[0]?.artworkUrl === "https://art.test/Idol.jpg"))?.queue[0]?.artworkUrl,
    ).toBe("https://art.test/Idol.jpg");
    fake.finishTrack(GUILD);
    await eventually(
      () => notices.length,
      (n) => n > 0,
    );
    expect(notices[0]?.notice).toMatchObject({
      thumbnailUrl: "https://art.test/Idol.jpg",
      author: { iconUrl: "https://icon.test/YOASOBI", url: "https://music.youtube.com/watch?v=idol" },
    });
  });

  test("a playlist carries its picture; with use_playlist_url its tracks link to the playlist", async () => {
    art(true);
    await play("lemon");
    await eventually(stored, (s) => s?.current?.title === "Lemon");
    expect(await play(PLAYLIST_URL)).toMatchObject({ playlist: { thumbnail: "https://art.test/list.jpg" } });
    fake.finishTrack(GUILD);
    await eventually(
      () => notices.length,
      (n) => n > 0,
    );
    expect(notices[0]?.notice.author?.url).toBe(PLAYLIST_URL);
  });
});

describe("autocomplete on the engine (#104, spec #69)", () => {
  test("suggestions come from the node, and a repeated query does not search again", async () => {
    const before = fake.searches().length;
    expect(await music.suggest("idol")).toEqual([
      { name: "(YOASOBI) Idol", value: "https://music.youtube.com/watch?v=idol" },
    ]);
    await music.suggest("idol");
    expect(fake.searches().length).toBe(before + 1);
    expect(music.suggestionStats().entries).toBe(1);
    music.clearSuggestions();
    await music.suggest("idol");
    expect(fake.searches().length).toBe(before + 2);
  });
});

describe("#104 review fixes on the engine", () => {
  const engineWith = (artwork: Parameters<typeof createMusic>[0]["artwork"]) => {
    for (const event of ["trackStart", "queueEnd", "playerDestroy", "playerSocketClosed"] as const) {
      lavalink.removeAllListeners(event);
    }
    music = createMusic({
      lavalink,
      publisher: createPlayerPublisher(redis),
      announce: async (channelId, notice) => {
        notices.push({ channelId, notice });
      },
      now: () => clock,
      artwork,
    });
  };

  test("a slow picture never holds back the Dashboard: the started track is published first", async () => {
    let release: (url: string | null) => void = () => {};
    const pending = new Promise<string | null>((resolve) => {
      release = resolve;
    });
    engineWith({ trackArt: () => pending, playlistArt: async () => null, icon: async () => "https://icon.test/x" });
    void play("lemon");
    expect((await eventually(stored, (s) => s?.current?.title === "Lemon"))?.current?.title).toBe("Lemon");
    release("https://art.test/late.jpg");
    expect(
      (await eventually(stored, (s) => s?.current?.artworkUrl === "https://art.test/late.jpg"))?.current?.artworkUrl,
    ).toBe("https://art.test/late.jpg");
  });

  test("the now-playing notice waits for a picture still resolving when the track starts (#178)", async () => {
    let release: (url: string | null) => void = () => {};
    const late = new Promise<string | null>((resolve) => {
      release = resolve;
    });
    engineWith({
      trackArt: (t) => (t.info.title === "Idol" ? late : Promise.resolve(null)),
      playlistArt: async () => null,
      icon: async () => "https://icon.test/x",
    });
    await play("lemon");
    await eventually(stored, (s) => s?.current?.title === "Lemon");
    await play("idol");
    fake.finishTrack(GUILD);
    await eventually(stored, (s) => s?.current?.title === "Idol");
    setTimeout(() => release("https://art.test/maxres.jpg"), 100);
    await eventually(
      () => notices.length,
      (n) => n > 0,
    );
    expect(notices[0]?.notice.thumbnailUrl).toBe("https://art.test/maxres.jpg");
  });

  test("a playlist track, whose picture is first looked up at its start, is announced with it (#178)", async () => {
    const asked: string[] = [];
    engineWith({
      trackArt: async (t) => {
        asked.push(t.info.title);
        await Bun.sleep(100);
        return `https://art.test/${t.info.title}.jpg`;
      },
      playlistArt: async () => null,
      icon: async () => "https://icon.test/x",
    });
    await play("lemon");
    await eventually(stored, (s) => s?.current?.title === "Lemon");
    await play(PLAYLIST_URL);
    const first = PLAYLISTS[0]?.tracks[0]?.title ?? "";
    expect(asked).not.toContain(first);
    fake.finishTrack(GUILD);
    await eventually(
      () => notices.length,
      (n) => n > 0,
    );
    expect(notices[0]?.notice.thumbnailUrl).toBe(`https://art.test/${first}.jpg`);
  });

  test("a picture slower than the budget does not hold back the notice (#178)", async () => {
    engineWith({
      trackArt: (t) => (t.info.title === "Idol" ? new Promise(() => {}) : Promise.resolve(null)),
      playlistArt: async () => null,
      icon: async () => "https://icon.test/x",
    });
    await play("lemon");
    await eventually(stored, (s) => s?.current?.title === "Lemon");
    await play("idol");
    fake.finishTrack(GUILD);
    const started = Date.now();
    await eventually(
      () => notices.length,
      (n) => n > 0,
      3000,
    );
    expect(Date.now() - started).toBeLessThan(2500);
    expect(notices[0]?.notice.description).toContain("**Idol**");
  });

  test("a picture that did not check out shows none, not Lavalink's", async () => {
    engineWith({ trackArt: async () => null, playlistArt: async () => null, icon: async () => "https://icon.test/x" });
    await play("lemon");
    await play("idol");
    const state = await eventually(stored, (s) => s?.queue.length === 1);
    expect(state?.queue[0]?.artworkUrl).toBeNull();
  });

  test("a playlist reply carries the playlist display icon", async () => {
    const seen: Array<boolean | undefined> = [];
    engineWith({
      trackArt: async () => null,
      playlistArt: async () => "https://art.test/list.jpg",
      icon: async (_t, _p, display) => {
        seen.push(display);
        return display ? "https://icon.test/display" : "https://icon.test/track";
      },
    });
    expect(await play(PLAYLIST_URL)).toMatchObject({ playlist: { icon: "https://icon.test/display" } });
    expect(seen).toContain(true);
  });
});

describe("notices go to the Music Channel when one is set (#106, spec #12)", () => {
  test("the now-playing notice goes to the Guild's Music Channel instead of the command's channel", async () => {
    for (const event of ["trackStart", "queueEnd", "playerDestroy", "playerSocketClosed"] as const) {
      lavalink.removeAllListeners(event);
    }
    // Its own list: a notice still in flight from an earlier test must not land here.
    const mine: typeof notices = [];
    music = createMusic({
      lavalink,
      publisher: createPlayerPublisher(redis),
      announce: async (channelId, notice) => {
        mine.push({ channelId, notice });
      },
      now: () => clock,
      noticeChannel: (guildId) => (guildId === GUILD ? "4242" : null),
    });
    await play("lemon");
    await eventually(stored, (s) => s?.current?.title === "Lemon");
    await play("idol");
    fake.finishTrack(GUILD);
    await eventually(
      () => mine.length,
      (n) => n > 0,
    );
    expect(mine[0]?.channelId).toBe("4242");
  });
});

test("a Music Channel the Bot cannot post in falls back to the command's channel (#106 review)", async () => {
  for (const event of ["trackStart", "queueEnd", "playerDestroy", "playerSocketClosed"] as const) {
    lavalink.removeAllListeners(event);
  }
  music = createMusic({
    lavalink,
    publisher: createPlayerPublisher(redis),
    announce: async (channelId, notice) => {
      if (channelId === "4242") return false;
      notices.push({ channelId, notice });
      return true;
    },
    now: () => clock,
    noticeChannel: () => "4242",
  });
  await play("lemon");
  await eventually(stored, (s) => s?.current?.title === "Lemon");
  await play("idol");
  fake.finishTrack(GUILD);
  await eventually(
    () => notices.length,
    (n) => n > 0,
  );
  expect(notices[0]?.channelId).toBe(TEXT);
});

test("Listening Sessions hear each track start and the Player leaving (#108)", async () => {
  for (const event of ["trackStart", "queueEnd", "playerDestroy", "playerSocketClosed"] as const) {
    lavalink.removeAllListeners(event);
  }
  const heard: string[] = [];
  music = createMusic({
    lavalink,
    publisher: createPlayerPublisher(redis),
    announce: async () => {},
    now: () => clock,
    history: {
      trackStarted: (guildId, track, voiceChannelId) => heard.push(`start ${guildId} ${track.title} ${voiceChannelId}`),
      playerGone: (guildId) => heard.push(`gone ${guildId}`),
    },
  });
  await play("lemon");
  await eventually(
    () => heard.length,
    (n) => n > 0,
  );
  fake.finishTrack(GUILD);
  await eventually(
    () => heard.length,
    (n) => n > 1,
  );
  expect(heard).toEqual([`start ${GUILD} Lemon ${VOICE}`, `gone ${GUILD}`]);
});

test("a Player Lavalink took down keeps its Listening Session: Queue Recovery brings it back (#108 review)", async () => {
  for (const event of ["trackStart", "queueEnd", "playerDestroy", "playerSocketClosed"] as const) {
    lavalink.removeAllListeners(event);
  }
  const gone: string[] = [];
  music = createMusic({
    lavalink,
    publisher: createPlayerPublisher(redis),
    announce: async () => {},
    now: () => clock,
    history: { trackStarted: () => {}, playerGone: (guildId) => gone.push(guildId) },
  });
  await play("lemon");
  await eventually(stored, (s) => s?.current?.title === "Lemon");
  const player = lavalink.getPlayer(GUILD);
  lavalink.emit("playerDestroy", player as never, "NodeDestroy" as never);
  await Bun.sleep(50);
  expect(gone).toEqual([]);
});

describe("silent playback from the operator console (#112, spec #119)", () => {
  test("a silent session posts nothing to Discord, even when someone queues from Discord later", async () => {
    for (const event of ["trackStart", "queueEnd", "playerDestroy", "playerSocketClosed"] as const) {
      lavalink.removeAllListeners(event);
    }
    const mine: typeof notices = [];
    music = createMusic({
      lavalink,
      publisher: createPlayerPublisher(redis),
      announce: async (channelId, notice) => {
        mine.push({ channelId, notice });
      },
      now: () => clock,
    });
    await music.play({
      guildId: GUILD,
      voiceChannelId: VOICE,
      textChannelId: TEXT,
      query: "lemon",
      requester: dee,
      silent: true,
    });
    await eventually(stored, (s) => s?.current?.title === "Lemon");
    // A Discord /play into the same session does not end the silence (v5: the flag lasts the session).
    await play("idol");
    fake.finishTrack(GUILD);
    await eventually(stored, (s) => s?.current?.title === "Idol");
    await Bun.sleep(200);
    expect(mine).toEqual([]);
  });

  test("a console play that finds nothing leaves a Discord session announcing as before", async () => {
    for (const event of ["trackStart", "queueEnd", "playerDestroy", "playerSocketClosed"] as const) {
      lavalink.removeAllListeners(event);
    }
    const mine: typeof notices = [];
    music = createMusic({
      lavalink,
      publisher: createPlayerPublisher(redis),
      announce: async (channelId, notice) => {
        mine.push({ channelId, notice });
      },
      now: () => clock,
    });
    await play("lemon");
    await eventually(stored, (s) => s?.current?.title === "Lemon");
    const typo = await music.play({
      guildId: GUILD,
      voiceChannelId: VOICE,
      textChannelId: TEXT,
      query: "no such song",
      requester: dee,
      silent: true,
    });
    expect(typo).toEqual({ kind: "error", reason: "not-found" });
    await play("idol");
    fake.finishTrack(GUILD);
    await eventually(
      () => mine.length,
      (n) => n > 0,
    );
    expect(mine[0]?.notice.description).toContain("**Idol**");
  });

  test("a silent playlist posts nothing as its tracks go by", async () => {
    for (const event of ["trackStart", "queueEnd", "playerDestroy", "playerSocketClosed"] as const) {
      lavalink.removeAllListeners(event);
    }
    const mine: typeof notices = [];
    music = createMusic({
      lavalink,
      publisher: createPlayerPublisher(redis),
      announce: async (channelId, notice) => {
        mine.push({ channelId, notice });
      },
      now: () => clock,
    });
    const result = await music.play({
      guildId: GUILD,
      voiceChannelId: VOICE,
      textChannelId: TEXT,
      query: PLAYLIST_URL,
      requester: dee,
      silent: true,
    });
    expect(result).toMatchObject({ kind: "playlist" });
    const first = (await eventually(stored, (s) => Boolean(s?.current)))?.current?.title;
    fake.finishTrack(GUILD);
    await eventually(stored, (s) => Boolean(s?.current) && s?.current?.title !== first);
    await Bun.sleep(200);
    expect(mine).toEqual([]);
  });
});
