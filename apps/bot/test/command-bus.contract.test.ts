import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { type FakeLavalink, startFakeLavalink } from "@narze/fake-lavalink";
import {
  Channels,
  type CommandResult,
  CommandResultSchema,
  DEFAULT_REDIS_URL,
  type PlayerAction,
  type PlayerCommand,
  type PlayerState,
  RedisKeys,
} from "@narze/shared";
import Redis from "ioredis";
import type { LavalinkManager } from "lavalink-client";
import { startCommandBus } from "../src/command-bus";
import { createLavalink } from "../src/lavalink";
import { createMusic, type Music } from "../src/music/music";
import { createPlayerPublisher } from "../src/music/player-state";

const BOT = { id: "1100000000000000001", username: "narze-test" };
const GUILD = "970000000000000001";
const dee = { id: "500000000000000001", name: "Dee", avatarUrl: null };
const CATALOG = [
  { title: "Lemon", author: "Kenshi Yonezu", uri: "https://music.youtube.com/watch?v=lemon", lengthMs: 255_000 },
  { title: "Idol", author: "YOASOBI", uri: "https://music.youtube.com/watch?v=idol", lengthMs: 213_000 },
  { title: "Gurenge", author: "LiSA", uri: "https://music.youtube.com/watch?v=gurenge", lengthMs: 239_000 },
  { title: "Pretender", author: "HIGE DANdism", uri: "https://music.youtube.com/watch?v=pretender", lengthMs: 326_000 },
];
const uriOf = (title: string) => CATALOG.find((t) => t.title === title)?.uri ?? "";

const url = process.env.REDIS_URL ?? DEFAULT_REDIS_URL;
const redis = new Redis(url);
const results = new Redis(url);
let fake: FakeLavalink;
let lavalink: LavalinkManager;
let music: Music;
let stopBus: () => Promise<void>;
const received = new Map<string, CommandResult>();

results.on("message", (_c, raw) => {
  const result = CommandResultSchema.parse(JSON.parse(raw));
  received.set(result.id, result);
});

async function send(command: PlayerAction): Promise<CommandResult> {
  const id = crypto.randomUUID();
  const message: PlayerCommand = { id, guildId: GUILD, actor: dee, command };
  await redis.publish(Channels.botCommands, JSON.stringify(message));
  const until = Date.now() + 3000;
  while (!received.has(id) && Date.now() < until) await Bun.sleep(10);
  const result = received.get(id);
  if (!result) throw new Error(`no result for ${command.action}`);
  return result;
}

beforeEach(async () => {
  await results.subscribe(Channels.botCommandResults);
  await redis.del(RedisKeys.playerState(GUILD), RedisKeys.playerSummary(GUILD));
  fake = await startFakeLavalink({ password: "pw", catalog: CATALOG });
  lavalink = createLavalink({ host: "127.0.0.1", port: fake.port, password: "pw", client: BOT, sendToShard: () => {} });
  // Without a listener the library throws the error of a node that is away.
  lavalink.nodeManager.on("error", () => {});
  const ready = new Promise<void>((resolve) => lavalink.nodeManager.on("connect", () => resolve()));
  await lavalink.init(BOT);
  await ready;
  while (!lavalink.nodeManager.leastUsedNodes()[0]?.sessionId) await Bun.sleep(5);
  music = createMusic({ lavalink, publisher: createPlayerPublisher(redis), announce: async () => {}, epoch: "bus" });
  stopBus = await startCommandBus({
    subscriber: new Redis(url),
    redis,
    music,
    ready: () => lavalink.nodeManager.leastUsedNodes().length > 0,
    textChannelFor: () => "71",
  });
});

afterEach(async () => {
  await stopBus();
  for (const node of lavalink.nodeManager.nodes.values()) node.destroy();
  fake.stop();
});

afterAll(async () => {
  await redis.del(RedisKeys.playerState(GUILD), RedisKeys.playerSummary(GUILD));
  await redis.quit();
  await results.quit();
});

describe("commands relayed from the Backend reach the engine (#101)", () => {
  test("a web play joins the chosen channel, plays as the acting user, and answers ok", async () => {
    expect(await send({ action: "play", query: "lemon", next: false, voiceChannelId: "70" })).toMatchObject({
      ok: true,
    });
    expect(music.status(GUILD)).toMatchObject({ voiceChannelId: "70", current: { title: "Lemon", requester: dee } });
  });

  test("a play with no channel and no Bot in voice asks for a channel (the picker, spec #86)", async () => {
    expect(await send({ action: "play", query: "lemon", next: false, voiceChannelId: null })).toEqual({
      id: expect.any(String),
      ok: false,
      error: "voice-channel-required",
    });
  });

  test("two people who press pause together pause, and resume together resume (#213)", async () => {
    await send({ action: "play", query: "lemon", next: false, voiceChannelId: "70" });
    for (const [action, paused] of [
      ["pause", true],
      ["resume", false],
      ["pause", true],
    ] as const) {
      expect(await Promise.all([send({ action }), send({ action })])).toMatchObject([{ ok: true }, { ok: true }]);
      expect(music.status(GUILD)?.paused).toBe(paused);
    }
  });

  test("pause, resume, volume, seek, loop and previous are carried out", async () => {
    await send({ action: "play", query: "lemon", next: false, voiceChannelId: "70" });
    await send({ action: "play", query: "idol", next: false, voiceChannelId: null });
    const until = Date.now() + 2000;
    while (!music.status(GUILD)?.playing && Date.now() < until) await Bun.sleep(10);
    expect(await send({ action: "pause" })).toMatchObject({ ok: true });
    expect(music.status(GUILD)?.paused).toBe(true);
    expect(await send({ action: "resume" })).toMatchObject({ ok: true });
    expect(music.status(GUILD)?.paused).toBe(false);
    expect(await send({ action: "volume", volume: 40 })).toMatchObject({ ok: true });
    expect(fake.player(GUILD)?.volume).toBe(40);
    expect(await send({ action: "seek", positionMs: 20_000 })).toMatchObject({ ok: true });
    expect(await send({ action: "loop", mode: null })).toMatchObject({ ok: true });
    expect(await send({ action: "previous" })).toMatchObject({ ok: true });
    expect(fake.player(GUILD)?.position).toBe(0);
  });

  test("a play aimed at another channel than the Player's is refused (a Player started meanwhile)", async () => {
    await send({ action: "play", query: "lemon", next: false, voiceChannelId: "70" });
    expect(await send({ action: "play", query: "idol", next: false, voiceChannelId: "71" })).toMatchObject({
      ok: false,
      error: "other-voice",
    });
    expect(await send({ action: "play", query: "idol", next: false, voiceChannelId: null })).toMatchObject({
      ok: true,
    });
  });

  test("play now says what undoes it, once; from idle there is nothing to undo (#191)", async () => {
    const now = (query: string, voiceChannelId: string | null = null): PlayerAction => ({
      action: "play",
      query,
      next: false,
      now: true,
      voiceChannelId,
    });
    expect(await send(now("lemon", "70"))).toEqual({ id: expect.any(String), ok: true });
    const { undo } = await send(now("idol"));
    expect(undo).toBeString();
    const until = Date.now() + 2000;
    while (music.status(GUILD)?.current?.title !== "Idol" && Date.now() < until) await Bun.sleep(10);
    expect(await send({ action: "undo", id: undo ?? "" })).toEqual({ id: expect.any(String), ok: true });
    expect(music.status(GUILD)?.current?.title).toBe("Lemon");
    expect(await send({ action: "undo", id: undo ?? "" })).toMatchObject({ ok: false, error: "undo-gone" });
  });

  test("a song that goes into the Queue says where it is and what takes it out again (#207)", async () => {
    const add = (query: string, next = false): PlayerAction => ({ action: "play", query, next, voiceChannelId: "70" });
    expect(await send(add("lemon"))).toEqual({ id: expect.any(String), ok: true });
    const { undo, place } = await send(add("idol"));
    expect(place).toBe(1);
    expect(await send(add("lemon"))).toMatchObject({ ok: true, place: 2 });
    expect(await send(add("lemon", true))).toMatchObject({ ok: true, place: 1 });
    expect(await send({ action: "undo", id: undo ?? "" })).toEqual({ id: expect.any(String), ok: true });
    expect(music.status(GUILD)?.queue.map((t) => t.title)).toEqual(["Lemon", "Lemon"]);
  });

  test("an action with no player answers no-player", async () => {
    expect(await send({ action: "skip" })).toMatchObject({ ok: false, error: "no-player" });
    expect(await send({ action: "undo", id: "x" })).toMatchObject({ ok: false, error: "no-player" });
  });

  describe("the Queue, edited over the bus (#209)", () => {
    const current = () => music.status(GUILD)?.current?.title;
    const queue = () => music.status(GUILD)?.queue.map((t) => t.title);
    const published = async () => {
      const raw = await redis.get(RedisKeys.playerState(GUILD));
      return raw ? (JSON.parse(raw) as PlayerState) : null;
    };
    const plays = async (title: string) => {
      const until = Date.now() + 2000;
      while ((await published())?.current?.title !== title && Date.now() < until) await Bun.sleep(10);
      expect(current()).toBe(title);
    };
    const ok = { id: expect.any(String), ok: true };
    const refused = (error: string) => ({ id: expect.any(String), ok: false, error });

    /** Lemon plays; Idol, Gurenge and Pretender wait. */
    beforeEach(async () => {
      for (const [i, query] of ["lemon", "idol", "gurenge", "pretender"].entries())
        await send({ action: "play", query, next: false, voiceChannelId: i === 0 ? "70" : null });
      await plays("Lemon");
      expect(queue()).toEqual(["Idol", "Gurenge", "Pretender"]);
    });

    test("skip plays the next song, and on the last one the Player leaves", async () => {
      expect(await send({ action: "skip" })).toEqual(ok);
      await plays("Idol");
      expect(queue()).toEqual(["Gurenge", "Pretender"]);
      await send({ action: "clear" });
      expect(await send({ action: "skip" })).toEqual(ok);
      expect(music.status(GUILD)).toBeNull();
    });

    test("move takes the song that was named to its new place, up or down", async () => {
      expect(await send({ action: "move", from: 2, to: 0, uri: uriOf("Pretender") })).toEqual(ok);
      expect(queue()).toEqual(["Pretender", "Idol", "Gurenge"]);
      expect(await send({ action: "move", from: 0, to: 2, uri: uriOf("Pretender") })).toEqual(ok);
      expect(queue()).toEqual(["Idol", "Pretender", "Gurenge"]);
      expect((await published())?.queue.map((t) => t.title)).toEqual(["Idol", "Pretender", "Gurenge"]);
    });

    test("remove takes out only the song that was named; clear empties the Queue and the song plays on", async () => {
      expect(await send({ action: "remove", index: 1, uri: uriOf("Gurenge") })).toEqual(ok);
      expect(queue()).toEqual(["Idol", "Pretender"]);
      expect(await send({ action: "clear" })).toEqual(ok);
      expect(queue()).toEqual([]);
      expect(current()).toBe("Lemon");
      expect((await published())?.queue).toEqual([]);
    });

    test("play now starts a queued song and keeps the others in order", async () => {
      expect(await send({ action: "playNow", index: 1, uri: uriOf("Gurenge") })).toEqual(ok);
      await plays("Gurenge");
      expect(queue()).toEqual(["Idol", "Pretender"]);
    });

    test("shuffle keeps the same songs as a new revision, and is refused with one song waiting", async () => {
      const before = (await published())?.revision ?? 0;
      expect(await send({ action: "shuffle" })).toEqual(ok);
      expect(queue()?.toSorted()).toEqual(["Gurenge", "Idol", "Pretender"]);
      expect((await published())?.revision).toBeGreaterThan(before);
      await send({ action: "clear" });
      await send({ action: "play", query: "idol", next: false, voiceChannelId: null });
      expect(await send({ action: "shuffle" })).toEqual(refused("queue-too-short"));
    });

    test("an edit that names a song no longer there is refused, and nothing changes", async () => {
      expect(await send({ action: "move", from: 0, to: 2, uri: uriOf("Gurenge") })).toEqual(refused("stale"));
      expect(await send({ action: "remove", index: 0, uri: uriOf("Pretender") })).toEqual(refused("stale"));
      expect(await send({ action: "playNow", index: 0, uri: uriOf("Pretender") })).toEqual(refused("stale"));
      expect(await send({ action: "remove", index: 9, uri: uriOf("Idol") })).toEqual(refused("invalid-index"));
      expect(queue()).toEqual(["Idol", "Gurenge", "Pretender"]);
      expect(current()).toBe("Lemon");
    });

    test("while Lavalink is away every command says so and changes nothing", async () => {
      music.nodeLost();
      fake.stop();
      const until = Date.now() + 2000;
      while (lavalink.nodeManager.leastUsedNodes().length > 0 && Date.now() < until) await Bun.sleep(10);
      expect(await send({ action: "pause" })).toEqual(refused("not-ready"));
      expect(await send({ action: "clear" })).toEqual(refused("not-ready"));
      expect(await send({ action: "play", query: "idol", next: false, voiceChannelId: null })).toEqual(
        refused("not-ready"),
      );
      expect(music.status(GUILD)?.paused).toBe(false);
      expect(queue()).toEqual(["Idol", "Gurenge", "Pretender"]);
    });
  });
});
