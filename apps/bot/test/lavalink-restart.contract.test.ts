import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { EventEmitter } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type FakeLavalink, type FakeLavalinkOptions, startFakeLavalink } from "@narze/fake-lavalink";
import {
  Channels,
  DEFAULT_REDIS_URL,
  type GuildEvent,
  GuildEventTypes,
  type PlayerState,
  PlayerStateSchema,
  RedisKeys,
} from "@narze/shared";
import Redis from "ioredis";
import type { LavalinkManager } from "lavalink-client";
import { createLavalink } from "../src/lavalink";
import { watchLavalink } from "../src/lavalink-watch";
import { createMusic, type Music, STALE_AFTER_MS } from "../src/music/music";
import { createPlayerPublisher } from "../src/music/player-state";
import { createSnapshotStore, type SnapshotStore } from "../src/music/queue-snapshot";

const BOT = { id: "1100000000000000001", username: "narze-test" };
const PLAYING = "965000000000000001";
const PAUSED = "965000000000000002";
const IDLE = "965000000000000003";
const GUILDS = [PLAYING, PAUSED, IDLE];
const VOICE = "70";
const dee = { id: "500000000000000001", name: "Dee", avatarUrl: null };
const CATALOG = ["Lemon", "Idol", "Gurenge", "Pretender"].map((title) => ({
  title,
  author: "Artist",
  uri: `https://music.youtube.com/watch?v=${title.toLowerCase()}`,
  lengthMs: 240_000,
}));
const RETRY_MS = 50;
const VOICE_ANSWER_MS = 400;

const redis = new Redis(process.env.REDIS_URL ?? DEFAULT_REDIS_URL);
const stateOf = async (guildId: string): Promise<PlayerState | null> => {
  const raw = await redis.get(RedisKeys.playerState(guildId));
  return raw ? PlayerStateSchema.parse(JSON.parse(raw)) : null;
};
const forget = () => redis.del(GUILDS.flatMap((g) => [RedisKeys.playerState(g), RedisKeys.playerSummary(g)]));

async function until(what: string, ok: () => unknown, ms = 4000): Promise<void> {
  const end = Date.now() + ms;
  while (!(await ok())) {
    if (Date.now() > end) throw new Error(`never happened: ${what}`);
    await Bun.sleep(10);
  }
}

/** One Bot process as main.ts wires it, with Discord's gateway played by an emitter. */
async function startBot(port: number, snapshots: SnapshotStore, echoMs = 0, clientId = BOT.id) {
  const discord = new EventEmitter();
  const left: string[] = [];
  const started: Array<{ guildId: string; title: string; recovered: boolean }> = [];
  const gone: string[] = [];
  const notices: string[] = [];
  const log: string[] = [];
  let ahead = 0;
  let mute = false;
  const lavalink: LavalinkManager = createLavalink({
    host: "127.0.0.1",
    port,
    password: "pw",
    client: { ...BOT, id: clientId },
    retryDelayMs: RETRY_MS,
    voiceAnswerMs: VOICE_ANSWER_MS,
    sendToShard: (guildId, payload) => {
      const channelId = (payload as { d: { channel_id: string | null } }).d.channel_id;
      if (!channelId) left.push(guildId);
      if (mute) return;
      const echo = () => {
        voiceState(guildId, channelId);
        if (channelId) voiceServer(guildId);
      };
      // Discord answers a moment later, also to a leave that a new join has overtaken.
      if (echoMs > 0) setTimeout(echo, echoMs);
      else echo();
    },
  });
  const voiceState = (guild_id: string, channel_id: string | null) =>
    discord.emit("raw", {
      t: "VOICE_STATE_UPDATE",
      d: { guild_id, user_id: BOT.id, session_id: `voice-${guild_id}`, channel_id },
    });
  const voiceServer = (guild_id: string, token = "t") =>
    discord.emit("raw", { t: "VOICE_SERVER_UPDATE", d: { guild_id, token, endpoint: "e" } });
  const music: Music = createMusic({
    lavalink,
    publisher: createPlayerPublisher(redis),
    announce: async (_channel, notice) => {
      notices.push(notice.description ?? "");
    },
    snapshots,
    now: () => Date.now() + ahead,
    history: {
      trackStarted: (guildId, track, _voice, recovered) => started.push({ guildId, title: track.title, recovered }),
      playerGone: (guildId) => gone.push(guildId),
    },
  });
  let tries = 0;
  lavalink.nodeManager.on("reconnecting", () => tries++);
  const watch = watchLavalink({
    lavalink,
    discord,
    music,
    stillThere: () => true,
    recoveryDelayMs: 100,
    log: { log: (line: string) => log.push(line), warn: (line: string) => log.push(line) },
  });
  await lavalink.init(BOT);
  watch.start();
  const play = (guildId: string, query: string) =>
    music.play({ guildId, voiceChannelId: VOICE, textChannelId: "71", query, requester: dee });
  return {
    lavalink,
    music,
    watch,
    play,
    voiceState,
    voiceServer,
    left,
    started,
    gone,
    notices,
    log,
    tries: () => tries,
    /** Discord says nothing: the channel is full, or nothing changed. */
    discordSilent: (silent: boolean) => {
      mute = silent;
    },
    later: (ms: number) => {
      ahead += ms;
    },
    /** The process dies: nothing it registered runs again. */
    async kill() {
      lavalink.removeAllListeners();
      for (const node of lavalink.nodeManager.nodes.values()) {
        // Destroyed in the middle of a try, the library leaves the socket's error to nobody.
        await until("no try under way", () => node.connected || !(node as unknown as { socket: unknown }).socket);
        node.disconnect();
        node.destroy(undefined, true);
      }
    },
  };
}
type Bot = Awaited<ReturnType<typeof startBot>>;

let fake: FakeLavalink;
let port: number;
let dir: string;
let snapshots: SnapshotStore;
let bot: Bot;

const startNode = async (options: Partial<FakeLavalinkOptions> = {}) => {
  fake = await startFakeLavalink({ password: "pw", port, catalog: CATALOG, ...options });
  port = fake.port;
};
const connected = () => until("the node is ready", () => bot.watch.ready() && fake.sessionIds().length > 0);
const away = () => until("the Bot sees the node is gone", () => !bot.watch.ready());

beforeEach(async () => {
  await forget();
  dir = await mkdtemp(join(tmpdir(), "narze-restart-"));
  snapshots = createSnapshotStore(dir);
  port = 0;
  await startNode();
  bot = await startBot(port, snapshots);
  await connected();
});
afterEach(async () => {
  await bot.kill();
  fake.stop();
  await forget();
  // Behind every write still under way, or the directory comes back after it is removed.
  await Promise.all(GUILDS.map((g) => snapshots.clear(g)));
  await rm(dir, { recursive: true, force: true });
});
afterAll(() => redis.quit());

/** When Lemon was at 60 s, and how far it can have come since: a loaded machine takes its time. */
let soughtAt = 0;
const lemonByNow = () => 60_000 + Date.now() - soughtAt;

/** Lemon 60 s in with Idol queued and 24/7 on; Gurenge paused at 90 s; an Idle Player that only waits. */
async function threeGuilds(): Promise<void> {
  await bot.play(PLAYING, "lemon");
  await bot.play(PLAYING, "idol");
  await bot.play(PAUSED, "gurenge");
  await bot.play(IDLE, "pretender");
  await until("three songs start", () => bot.started.length === 3);
  await bot.music.setTwentyFourSeven(PLAYING);
  await bot.music.setTwentyFourSeven(IDLE);
  await bot.music.setVolume(PLAYING, 40);
  soughtAt = Date.now();
  await bot.music.seek(PLAYING, 60_000);
  await bot.music.seek(PAUSED, 90_000);
  await bot.music.togglePause(PAUSED);
  await bot.music.skip(IDLE);
  await until("the Idle Player", async () => (await stateOf(IDLE))?.current === null);
  bot.started.length = 0;
  bot.notices.length = 0;
}

test("the Bot is ready for commands only once the node can search", async () => {
  await bot.kill();
  fake.stop();
  fake = await startFakeLavalink({ password: "pw", catalog: CATALOG, infoDelayMs: 200 });
  bot = await startBot(fake.port, snapshots);
  await until("ready", () => bot.watch.ready());
  expect(await bot.play(PLAYING, "lemon")).toMatchObject({ kind: "started" });
});

for (const failure of ["empty", "json"] as const) {
  test(`a node whose first /v4/info fails (${failure}) while its socket stays open is used once it answers`, async () => {
    await threeGuilds();
    await bot.music.flush();
    fake.stop();
    await away();
    await startNode({ infoFailures: [failure, failure] });
    await until("Lemon plays on the new node", () => fake.player(PLAYING)?.track?.info.title === "Lemon");
    await until("the node counts as back", () => bot.log.at(-1) === "[bot] lavalink node main connected");
    expect(bot.watch.ready()).toBe(true);
    expect(await bot.play(PLAYING, "pretender")).toMatchObject({ kind: "queued" });
    // The music was not cut for it.
    expect(fake.sessionIds()).toHaveLength(1);

    await bot.kill();
    fake.stop();
    await startNode({ infoFailures: [failure] });
    bot = await startBot(port, snapshots);
    await until("ready", () => bot.watch.ready());
    await until("Queue Recovery", () => fake.player(PLAYING)?.track?.info.title === "Lemon");
  }, 15_000);
}

describe("Lavalink restarts under a running Bot (#209)", () => {
  test("a short absence: every Guild goes on where it was, once, and the paused one stays paused", async () => {
    await threeGuilds();
    fake.stop();
    await away();
    const lost = lemonByNow();
    // A clock that runs on without the node would show below.
    await Bun.sleep(1500);
    await bot.music.flush();
    await startNode();

    await until("Lemon plays on the new node", () => fake.player(PLAYING)?.track?.info.title === "Lemon");
    const playing = fake.player(PLAYING);
    expect(playing).toMatchObject({ paused: false, volume: 40, voice: { token: "t", sessionId: `voice-${PLAYING}` } });
    expect(playing?.position).toBeGreaterThanOrEqual(60_000);
    expect(playing?.position).toBeLessThanOrEqual(lost);
    await until("Gurenge is on the new node", () => fake.player(PAUSED)?.track?.info.title === "Gurenge");
    expect(fake.player(PAUSED)).toMatchObject({ paused: true });
    expect(fake.player(PAUSED)?.position).toBeGreaterThanOrEqual(90_000);
    expect(fake.player(PAUSED)?.position).toBeLessThanOrEqual(lost + 30_000);

    // Past the Queue Recovery every reconnect schedules: it must not play anything a second time.
    await Bun.sleep(400);
    expect(bot.started.toSorted((a, b) => a.guildId.localeCompare(b.guildId))).toEqual([
      { guildId: PLAYING, title: "Lemon", recovered: true },
      { guildId: PAUSED, title: "Gurenge", recovered: true },
    ]);
    expect(bot.notices).toEqual([]);
    expect(await stateOf(PLAYING)).toMatchObject({ paused: false, twentyFourSeven: true, volume: 40 });
    expect((await stateOf(PLAYING))?.recovering).toBeUndefined();
    expect((await stateOf(PLAYING))?.queue.map((t) => t.title)).toEqual(["Idol"]);
    expect(await stateOf(PAUSED)).toMatchObject({ paused: true, current: { title: "Gurenge" } });
    expect(bot.music.status(PAUSED)?.paused).toBe(true);
    expect(bot.left).toEqual([]);

    // All three can be used: the paused song goes on, the Idle Player plays, the queue moves on.
    await bot.music.togglePause(PAUSED);
    expect(fake.player(PAUSED)?.paused).toBe(false);
    await bot.play(IDLE, "idol");
    expect(fake.player(IDLE)).toMatchObject({ track: { info: { title: "Idol" } }, voice: { token: "t" } });
    fake.finishTrack(PLAYING);
    await until("Idol follows", () => fake.player(PLAYING)?.track?.info.title === "Idol");
  }, 15_000);

  test("meanwhile the Dashboard is told the song stands still and is coming back", async () => {
    await threeGuilds();
    fake.stop();
    await away();
    const lost = lemonByNow();
    await until("a recovering state", async () => (await stateOf(PLAYING))?.recovering);
    const state = await stateOf(PLAYING);
    expect(state).toMatchObject({ paused: true, current: { title: "Lemon" } });
    expect(state?.positionMs).toBeGreaterThanOrEqual(60_000);
    expect(state?.positionMs).toBeLessThanOrEqual(lost);
    expect(state?.queue.map((t) => t.title)).toEqual(["Idol"]);
    expect(bot.watch.ready()).toBe(false);
  }, 15_000);

  test("a long absence: the Bot keeps trying without filling the log, and all of it works again", async () => {
    await threeGuilds();
    bot.log.length = 0;
    fake.stop();
    // lavalink-client gives up after 5 tries unless told otherwise, and forgets the node.
    await until("12 tries", () => bot.tries() >= 12);
    expect(bot.log).toHaveLength(1);
    await startNode();
    await until("Lemon plays on the new node", () => fake.player(PLAYING)?.track?.info.title === "Lemon");
    await until("a second line", () => bot.log.length > 1);
    expect(bot.log.slice(1)).toEqual(["[bot] lavalink node main connected"]);
    expect(await bot.play(PLAYING, "pretender")).toMatchObject({ kind: "queued" });
    expect(bot.music.status(PLAYING)?.queue.map((t) => t.title)).toEqual(["Idol", "Pretender"]);
    expect(await bot.play(IDLE, "idol")).toMatchObject({ kind: "started" });
  }, 15_000);

  test("a node that goes away again before the song is back still brings it back once, at its place", async () => {
    await threeGuilds();
    let absent = 0;
    for (let i = 0; i < 8; i++) {
      fake.stop();
      await away();
      const since = Date.now();
      await Bun.sleep(100);
      absent += Date.now() - since;
      await startNode();
      await connected();
    }
    await until("Lemon plays on the last node", () => fake.player(PLAYING)?.track?.info.title === "Lemon");
    await until("the Dashboard sees it play", async () => (await stateOf(PLAYING))?.paused === false);
    expect(fake.player(PLAYING)?.position).toBeGreaterThanOrEqual(60_000);
    expect(fake.player(PLAYING)?.position).toBeLessThanOrEqual(lemonByNow() - absent);
    await until("Gurenge is back", () => fake.player(PAUSED)?.track?.info.title === "Gurenge");
    await Bun.sleep(100);
    expect(bot.music.status(PAUSED)?.paused).toBe(true);
    expect(bot.music.status(PLAYING)?.queue.map((t) => t.title)).toEqual(["Idol"]);
  }, 15_000);

  test("a song paused for hours stays paused at its place", async () => {
    await threeGuilds();
    bot.later(STALE_AFTER_MS + 1000);
    fake.stop();
    await away();
    await startNode();
    await until("Gurenge is on the new node", () => fake.player(PAUSED)?.track?.info.title === "Gurenge");
    await Bun.sleep(200);
    expect(fake.player(PAUSED)).toMatchObject({ paused: true });
    expect(fake.player(PAUSED)?.position).toBeGreaterThanOrEqual(90_000);
  }, 15_000);

  test("kicked from voice while the node is away: the Player is gone for the Dashboard and does not come back", async () => {
    await threeGuilds();
    await bot.music.flush();
    fake.stop();
    await away();
    bot.voiceState(PLAYING, null);
    await until("the Dashboard is told", async () => (await stateOf(PLAYING)) === null);
    expect(bot.gone).toEqual([PLAYING]);
    await until("the snapshot is cleared", async () => (await snapshots.all()).every((s) => s.guildId !== PLAYING));
    await startNode();
    await until("the other Guild is back", () => fake.player(PAUSED)?.track);
    await Bun.sleep(300);
    expect(fake.player(PLAYING)).toBeUndefined();
  }, 15_000);

  test("a voice server Discord moves meanwhile does not crash the Bot, and is the one used afterwards", async () => {
    await threeGuilds();
    fake.stop();
    await away();
    bot.voiceServer(PLAYING, "moved");
    await Bun.sleep(100);
    await startNode();
    await until("Lemon plays on the new node", () => fake.player(PLAYING)?.track?.info.title === "Lemon");
    expect(fake.player(PLAYING)?.voice).toMatchObject({ token: "moved" });
  }, 15_000);

  test("a song that ends as the node goes away: the next one plays from its start when it is back", async () => {
    await threeGuilds();
    fake.finishTrack(PLAYING);
    fake.stop();
    await away();
    await startNode();
    await until("Idol plays on the new node", () => fake.player(PLAYING)?.track?.info.title === "Idol");
    expect(fake.player(PLAYING)?.position).toBeLessThan(1000);
    await until("the Dashboard sees it play", async () => (await stateOf(PLAYING))?.recovering === undefined);
    expect(await stateOf(PLAYING)).toMatchObject({ paused: false, current: { title: "Idol" }, queue: [] });
    // Nobody heard it before: announced and counted like any other song, unlike the one that goes on.
    await until("Gurenge goes on", () => bot.started.length === 2);
    expect(bot.started).toContainEqual({ guildId: PLAYING, title: "Idol", recovered: false });
    expect(bot.started).toContainEqual({ guildId: PAUSED, title: "Gurenge", recovered: true });
    await until("a notice", () => bot.notices.length > 0);
    expect(bot.notices).toEqual([expect.stringContaining("Idol")]);
  }, 15_000);

  test("a node that dies without a word: the song goes back to where it was last heard, not past its end", async () => {
    await threeGuilds();
    const player = bot.lavalink.getPlayer(PLAYING);
    if (!player) throw new Error("no Player");
    // The heartbeat finds a dead connection after up to a minute; the last update is as old.
    await bot.music.seek(PLAYING, 200_000);
    player.lastPositionChange = Date.now() - 55_000;
    fake.stop();
    await away();
    await startNode();
    await until("Lemon plays on the new node", () => fake.player(PLAYING)?.track?.info.title === "Lemon");
    expect(fake.player(PLAYING)?.position).toBeGreaterThanOrEqual(200_000);
    expect(fake.player(PLAYING)?.position).toBeLessThanOrEqual(205_000);
  }, 15_000);

  test("voice that drops just before the node does ends as reconnected, not failed", async () => {
    await threeGuilds();
    const voice: string[] = [];
    const listener = redis.duplicate();
    await listener.subscribe(Channels.guildEvents);
    listener.on("message", (_channel, raw) => {
      const event = JSON.parse(raw) as GuildEvent;
      if (event.guildId === PLAYING && event.type.startsWith("voice:")) voice.push(event.type);
    });
    try {
      fake.closeVoice(PLAYING, 4014, true);
      await until("the drop is announced", () => voice.length === 1);
      fake.stop();
      await away();
      // Past the reconnect, which has no node to seek on.
      await Bun.sleep(2700);
      expect(voice).toEqual([GuildEventTypes.voiceDisconnect]);
      await startNode();
      await until("Lemon plays on the new node", () => fake.player(PLAYING)?.track?.info.title === "Lemon");
      await until("the drop ends", () => voice.length > 1);
      expect(voice).toEqual([GuildEventTypes.voiceDisconnect, GuildEventTypes.voiceReconnected]);
    } finally {
      await listener.quit();
    }
  }, 15_000);

  test("a Player that had no voice connection yet asks Discord for one, and its song comes back", async () => {
    await threeGuilds();
    const player = bot.lavalink.getPlayer(PLAYING);
    if (!player) throw new Error("no Player");
    player.voice = { endpoint: null, sessionId: null, token: null } as never;
    fake.stop();
    await away();
    await startNode();
    await until("Lemon plays on the new node", () => fake.player(PLAYING)?.track?.info.title === "Lemon");
    await until("it has a voice connection", () => fake.player(PLAYING)?.voice.token === "t");
  }, 15_000);

  test("a song the new node refuses is dropped alone: the next one plays, and is announced", async () => {
    await threeGuilds();
    await bot.play(PLAYING, "pretender");
    const current = bot.lavalink.getPlayer(PLAYING)?.queue.current;
    if (!current) throw new Error("nothing plays");
    fake.stop();
    await away();
    current.encoded = "not a track";
    await startNode();
    await until("Idol plays on the new node", () => fake.player(PLAYING)?.track?.info.title === "Idol");
    expect(fake.player(PLAYING)).toMatchObject({ paused: false, volume: 40, voice: { token: "t" } });
    expect(fake.player(PLAYING)?.position).toBeLessThan(1000);
    await until("the Dashboard sees it play", async () => (await stateOf(PLAYING))?.recovering === undefined);
    const state = await stateOf(PLAYING);
    expect(state).toMatchObject({ paused: false, twentyFourSeven: true, current: { title: "Idol" } });
    expect(state?.queue.map((t) => t.title)).toEqual(["Pretender"]);
    await until("it is counted", () => bot.started.some((s) => s.guildId === PLAYING));
    expect(bot.started).toContainEqual({ guildId: PLAYING, title: "Idol", recovered: false });
    await until("a notice", () => bot.notices.length > 0);
    expect(bot.notices).toEqual([expect.stringContaining("Idol")]);
    await bot.music.flush();
    expect((await snapshots.all()).find((s) => s.guildId === PLAYING)?.current?.info.title).toBe("Idol");
  }, 15_000);

  test("a refused song with nothing queued: the Bot waits with 24/7 on, and leaves without it", async () => {
    await threeGuilds();
    await bot.music.clear(PLAYING);
    fake.stop();
    await away();
    await startNode({ refusals: { [PLAYING]: [400], [PAUSED]: [400] } });
    await until("the other one leaves", async () => (await stateOf(PAUSED)) === null);
    await until("an Idle Player", async () => (await stateOf(PLAYING))?.recovering === undefined);
    expect(await stateOf(PLAYING)).toMatchObject({ current: null, queue: [], twentyFourSeven: true });
    expect(bot.left).toEqual([PAUSED]);
    expect(await bot.play(PLAYING, "idol")).toMatchObject({ kind: "started" });
    expect(fake.player(PLAYING)).toMatchObject({ track: { info: { title: "Idol" } }, voice: { token: "t" } });
  }, 15_000);

  test("a refused song paused for hours: the next one is there, paused, and starts when asked", async () => {
    await threeGuilds();
    await bot.play(PAUSED, "idol");
    bot.later(STALE_AFTER_MS + 1000);
    fake.stop();
    await away();
    await startNode({ refusals: { [PAUSED]: [400] } });
    await until("Idol is on the new node", () => fake.player(PAUSED)?.track?.info.title === "Idol");
    await until("the Dashboard sees it", async () => (await stateOf(PAUSED))?.recovering === undefined);
    await Bun.sleep(200);
    expect(fake.player(PAUSED)).toMatchObject({ paused: true });
    expect(bot.music.status(PAUSED)).toMatchObject({ paused: true, current: { title: "Idol" } });
    expect(await stateOf(PAUSED)).toMatchObject({ paused: true });
    await bot.music.togglePause(PAUSED);
    expect(fake.player(PAUSED)?.paused).toBe(false);
  }, 15_000);

  test("a node that fails one request is asked again: the song comes back at its place", async () => {
    await threeGuilds();
    fake.stop();
    await away();
    await startNode({ refusals: { [PLAYING]: [503] } });
    await until("Lemon plays on the new node", () => fake.player(PLAYING)?.track?.info.title === "Lemon");
    expect(fake.player(PLAYING)?.position).toBeGreaterThanOrEqual(60_000);
    expect(bot.music.status(PLAYING)?.queue.map((t) => t.title)).toEqual(["Idol"]);
  }, 15_000);

  test("Redis back before the node: an Idle Player does not stay as coming back (#211)", async () => {
    await threeGuilds();
    fake.stop();
    await away();
    await bot.music.republish();
    expect((await stateOf(IDLE))?.recovering).toBe(true);
    await startNode();
    await until("it waits again", async () => (await stateOf(IDLE))?.recovering === undefined);
  }, 15_000);

  test("a node that goes on failing costs no Queue: it comes back with the next node", async () => {
    await threeGuilds();
    fake.stop();
    await away();
    await startNode({ refusals: { [PLAYING]: Array(9).fill(503) } });
    await until("the Dashboard is told", async () => (await stateOf(PLAYING)) === null, 8000);
    fake.stop();
    await away();
    await startNode();
    await until("Lemon plays on the next node", () => fake.player(PLAYING)?.track?.info.title === "Lemon");
    expect(fake.player(PLAYING)?.position).toBeGreaterThanOrEqual(60_000);
    expect(bot.music.status(PLAYING)?.queue.map((t) => t.title)).toEqual(["Idol"]);
  }, 20_000);

  const during = {
    seek: () => bot.music.seek(PLAYING, 200_000),
    skip: () => bot.music.skip(PLAYING),
    pause: () => bot.music.togglePause(PLAYING),
    previous: () => bot.music.previous(PLAYING),
    playNow: () => bot.music.playNow(PLAYING, 0, "https://music.youtube.com/watch?v=idol"),
  };
  for (const [name, command] of Object.entries(during)) {
    test(`${name} while the song is being brought back takes effect, not just answers so (#213)`, async () => {
      await threeGuilds();
      fake.stop();
      await away();
      // The first try fails, so the song is on its way for a moment.
      await startNode({ refusals: { [PLAYING]: [503] } });
      await until("commands are taken again", () => bot.watch.ready());
      expect(fake.player(PLAYING)?.track ?? null).toBeNull();
      expect(await command()).toBeTruthy();
      await Bun.sleep(1500);
      const { track, position, paused } = fake.player(PLAYING) ?? {};
      const title = track?.info.title;
      if (name === "seek")
        expect({ title, there: (position ?? 0) >= 200_000 }).toEqual({ title: "Lemon", there: true });
      if (name === "previous")
        expect({ title, start: (position ?? 0) < 30_000 }).toEqual({ title: "Lemon", start: true });
      if (name === "pause") {
        expect({ title, paused }).toEqual({ title: "Lemon", paused: true });
        expect(bot.music.status(PLAYING)?.paused).toBe(true);
      }
      if (name === "skip" || name === "playNow") expect(title).toBe("Idol");
    }, 15_000);
  }

  /** The node takes `ms` to handle a song. */
  async function whileSongsTake(ms: number, run: () => Promise<void>): Promise<void> {
    const request = globalThis.fetch;
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === "PATCH" && String(init.body).includes('"encoded":"')) await Bun.sleep(ms);
      return request(url, init);
    }) as typeof fetch;
    try {
      await run();
    } finally {
      globalThis.fetch = request;
    }
  }

  test("pause, resume and volume hold also when the song is on its way to the node (#213)", async () => {
    await threeGuilds();
    await whileSongsTake(300, async () => {
      fake.stop();
      await away();
      await startNode();
      await until("commands are taken again", () => bot.watch.ready());
      await Bun.sleep(100);
      expect(fake.player(PLAYING)?.track ?? null).toBeNull();
      const [paused, , resumed] = await Promise.all([
        bot.music.togglePause(PLAYING),
        bot.music.setVolume(PLAYING, 77),
        bot.music.togglePause(PAUSED),
      ]);
      expect([paused?.paused, resumed?.paused]).toEqual([true, false]);
      await Bun.sleep(500);
      expect(fake.player(PLAYING)).toMatchObject({ paused: true, volume: 77 });
      expect(fake.player(PAUSED)).toMatchObject({ paused: false });
      expect([PLAYING, PAUSED].map((g) => bot.music.status(g)?.paused)).toEqual([true, false]);
    });
  }, 15_000);

  test("a command that waits too long is refused, and does not happen later (#213)", async () => {
    await threeGuilds();
    await whileSongsTake(3500, async () => {
      fake.stop();
      await away();
      await startNode();
      await until("commands are taken again", () => bot.watch.ready());
      const since = Date.now();
      await expect(bot.music.skip(PLAYING)).rejects.toThrow();
      // Discord takes no answer after 3 s.
      expect(Date.now() - since).toBeLessThan(3000);
      await until("Lemon is back", () => fake.player(PLAYING)?.track?.info.title === "Lemon", 8000);
      await Bun.sleep(300);
      expect(bot.music.status(PLAYING)?.current?.title).toBe("Lemon");
    });
  }, 20_000);

  test("a skip meant for a song that the node then refuses does not skip the next one (#213)", async () => {
    await threeGuilds();
    fake.stop();
    await away();
    await startNode({ refusals: { [PLAYING]: [503, 400] } });
    await until("commands are taken again", () => bot.watch.ready());
    await expect(bot.music.skip(PLAYING)).rejects.toThrow();
    await until("Idol plays", () => fake.player(PLAYING)?.track?.info.title === "Idol");
    await Bun.sleep(300);
    expect(bot.music.status(PLAYING)?.current?.title).toBe("Idol");
  }, 15_000);
});

describe("a Bot that starts with a node that fails its requests (#211)", () => {
  /** The Bot starts again, and the node refuses the first songs of PLAYING with these statuses. */
  async function restartInto(statuses: number[], echoMs = 0): Promise<void> {
    await bot.music.flush();
    await bot.kill();
    fake.stop();
    await startNode({ refusals: { [PLAYING]: statuses } });
    bot = await startBot(port, snapshots, echoMs);
  }

  test("a node that fails one request is asked again: the song comes back at its place", async () => {
    await threeGuilds();
    await restartInto([503]);
    await until("Lemon plays", () => fake.player(PLAYING)?.track?.info.title === "Lemon", 8000);
    expect(fake.player(PLAYING)?.position).toBeGreaterThanOrEqual(60_000);
    expect(bot.music.status(PLAYING)?.queue.map((t) => t.title)).toEqual(["Idol"]);
    expect(bot.notices.filter((n) => n.includes("Lemon"))).toHaveLength(1);
  }, 15_000);

  test("one failed request costs no Queue when Discord answers a moment later, as it does", async () => {
    await threeGuilds();
    await restartInto([503], 80);
    await until("Lemon plays", () => fake.player(PLAYING)?.track?.info.title === "Lemon", 8000);
    await Bun.sleep(300);
    expect(bot.music.status(PLAYING)?.queue.map((t) => t.title)).toEqual(["Idol"]);
    expect(bot.left).toEqual([]);
    expect((await snapshots.all()).map((s) => s.guildId)).toContain(PLAYING);
  }, 15_000);

  test("/leave or /join between the two tries is what counts, not the restore", async () => {
    await threeGuilds();
    await restartInto([503]);
    await until("the Player is there", () => bot.lavalink.getPlayer(PLAYING)?.queue.current, 8000);
    await Bun.sleep(300);
    expect(await bot.music.leave(PLAYING)).toBe(true);
    await Bun.sleep(1500);
    expect(bot.music.status(PLAYING)).toBeNull();

    await bot.play(PLAYING, "lemon");
    await until("Lemon starts", () => fake.player(PLAYING)?.track?.info.title === "Lemon");
    await restartInto([503]);
    await until("the Player is there", () => bot.lavalink.getPlayer(PLAYING)?.queue.current, 8000);
    await Bun.sleep(300);
    expect(await bot.music.join({ guildId: PLAYING, voiceChannelId: "99", textChannelId: "71" })).toBe("moved");
    await Bun.sleep(1500);
    expect(bot.music.status(PLAYING)?.voiceChannelId).toBe("99");
  }, 30_000);

  // "0" is what main.ts passes while DISCORD_CLIENT_ID is not set.
  for (const clientId of [BOT.id, "0"]) {
    test(`/join to another channel keeps the new Player when Discord answers late; a kick still ends it (client id ${clientId}) (#213)`, async () => {
      await bot.kill();
      bot = await startBot(port, snapshots, 80, clientId);
      await connected();
      await bot.play(PLAYING, "lemon");
      await until("Lemon starts", () => fake.player(PLAYING)?.track?.info.title === "Lemon");
      expect(await bot.music.join({ guildId: PLAYING, voiceChannelId: "99", textChannelId: "71" })).toBe("moved");
      await Bun.sleep(300);
      expect(bot.music.status(PLAYING)?.voiceChannelId).toBe("99");
      await bot.play(PLAYING, "idol");
      await until("Idol plays in the new channel", () => fake.player(PLAYING)?.track?.info.title === "Idol");

      bot.voiceState(PLAYING, null);
      await until("the kick ends the Player", () => bot.music.status(PLAYING) === null);
    }, 15_000);
  }

  test("a kick counts also after a join and a leave that Discord never answered (#213)", async () => {
    bot.discordSilent(true);
    await bot.music.join({ guildId: PLAYING, voiceChannelId: VOICE, textChannelId: "71" });
    await bot.music.leave(PLAYING);
    bot.discordSilent(false);
    await Bun.sleep(VOICE_ANSWER_MS + 100);
    await bot.play(PLAYING, "lemon");
    await until("Lemon starts", () => fake.player(PLAYING)?.track?.info.title === "Lemon");
    bot.voiceState(PLAYING, null);
    await until("the kick ends the Player", () => bot.music.status(PLAYING) === null);
  }, 15_000);

  test("a /play right after a restore that gave up keeps its Player when Discord answers late (#213)", async () => {
    await threeGuilds();
    await restartInto(Array(2).fill(503), 80);
    await until("the restore is under way", () => bot.lavalink.getPlayer(PLAYING)?.queue.current, 8000);
    await bot.play(PLAYING, "pretender");
    await Bun.sleep(300);
    expect(bot.music.status(PLAYING)?.current?.title).toBe("Pretender");
  }, 15_000);

  test("a snapshot that cannot be read costs only its own Guild", async () => {
    await threeGuilds();
    await bot.music.flush();
    await bot.kill();
    const [first, ...others] = await snapshots.all();
    if (!first?.current) throw new Error("the first snapshot has a song");
    await snapshots.save({ ...first, queue: [{ ...first.current, encoded: "" }] });
    bot = await startBot(port, snapshots);
    await until("the others are back", () => others.every((s) => bot.music.status(s.guildId)), 8000);
    // Nothing half built is left in its way.
    expect(bot.music.status(first.guildId)).toBeNull();
    await bot.play(first.guildId, "pretender");
    await until("a new song plays there", () => fake.player(first.guildId)?.track?.info.title === "Pretender");
  }, 15_000);

  test("/leave while the node refuses the song sends it no other song", async () => {
    await threeGuilds();
    const request = globalThis.fetch;
    // The node takes its time to answer about a song.
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      const answer = await request(url, init);
      if (init?.method === "PATCH" && String(init.body).includes('"encoded":"')) await Bun.sleep(300);
      return answer;
    }) as typeof fetch;
    try {
      await restartInto([400]);
      await until("the Player is there", () => bot.lavalink.getPlayer(PLAYING)?.queue.current, 8000);
      await Bun.sleep(100);
      expect(await bot.music.leave(PLAYING)).toBe(true);
      await Bun.sleep(800);
      expect(fake.player(PLAYING)?.track ?? null).toBeNull();
    } finally {
      globalThis.fetch = request;
    }
  }, 15_000);

  test("a paused song the node refuses leaves no pause behind for the next one", async () => {
    await threeGuilds();
    await bot.music.clear(PLAYING);
    await bot.music.togglePause(PLAYING);
    await restartInto([400]);
    await until("an Idle Player", async () => {
      const state = await stateOf(PLAYING);
      return state && state.recovering === undefined && state.current === null;
    });
    expect(await bot.play(PLAYING, "idol")).toMatchObject({ kind: "started" });
    await until("Idol starts", () => bot.started.some((s) => s.title === "Idol"));
    expect(bot.music.status(PLAYING)?.paused).toBe(false);
    expect(fake.player(PLAYING)?.paused).toBe(false);
  }, 15_000);

  test("a node that goes on failing costs no Queue: it comes back with the next node", async () => {
    await threeGuilds();
    await restartInto(Array(9).fill(503));
    await until("the Bot gives up for now", () => bot.lavalink.players.size === 2 && fake.player(PAUSED), 8000);
    await until("it is off the Dashboard", async () => (await stateOf(PLAYING)) === null, 8000);
    expect((await snapshots.all()).map((s) => s.guildId)).toContain(PLAYING);
    fake.stop();
    await away();
    await startNode();
    await until("Lemon plays on the next node", () => fake.player(PLAYING)?.track?.info.title === "Lemon", 8000);
    expect(bot.music.status(PLAYING)?.queue.map((t) => t.title)).toEqual(["Idol"]);
  }, 30_000);

  test("what was edited while the songs were coming back is kept when that gives up (#216)", async () => {
    await threeGuilds();
    await bot.play(PLAYING, "pretender");
    await restartInto(Array(9).fill(503));
    await until("the restore is under way", () => bot.lavalink.getPlayer(PLAYING)?.queue.tracks.length === 2, 8000);
    const [idol] = bot.music.status(PLAYING)?.queue ?? [];
    expect(await bot.music.remove(PLAYING, 0, idol?.uri ?? "")).toBe("ok");
    expect(await bot.music.setLoop(PLAYING, "queue")).toBe("queue");
    expect(await bot.music.setTwentyFourSeven(PLAYING)).toBe(false);
    await until("the Bot gives up for now", () => bot.music.status(PLAYING) === null, 8000);
    fake.stop();
    await away();
    await startNode();
    await until("Lemon plays on the next node", () => fake.player(PLAYING)?.track?.info.title === "Lemon", 8000);
    const status = bot.music.status(PLAYING);
    expect(status?.queue.map((t) => t.title)).toEqual(["Pretender"]);
    expect(status).toMatchObject({ loop: "queue", twentyFourSeven: false });
    // Still the song and the place of the moment it went away.
    expect(fake.player(PLAYING)?.position).toBeGreaterThanOrEqual(60_000);
    expect(fake.player(PLAYING)?.position).toBeLessThanOrEqual(lemonByNow());
    await until("it is in the history", () => bot.started.some((s) => s.guildId === PLAYING));
    expect(bot.started.find((s) => s.guildId === PLAYING)).toMatchObject({ title: "Lemon", recovered: true });
  }, 30_000);

  test("a song that never started is a new play after a restore that gave up (#216)", async () => {
    await threeGuilds();
    // Lemon is refused for good; then the node fails, before Idol has started.
    await restartInto([400, ...Array(8).fill(503)]);
    await until("Lemon is dropped", () => bot.music.status(PLAYING)?.current?.title === "Idol", 8000);
    await bot.music.setTwentyFourSeven(PLAYING);
    await until("the Bot gives up for now", () => bot.music.status(PLAYING) === null, 8000);
    fake.stop();
    await away();
    await startNode();
    await until("Idol plays on the next node", () => fake.player(PLAYING)?.track?.info.title === "Idol", 8000);
    await until("it is in the history", () => bot.started.some((s) => s.guildId === PLAYING));
    expect(bot.started.filter((s) => s.guildId === PLAYING)).toEqual([
      { guildId: PLAYING, title: "Idol", recovered: false },
    ]);
    expect(fake.player(PLAYING)?.position).toBeLessThan(5000);
  }, 30_000);

  test("a song that an undo was bringing back keeps its place when the node goes away (#216)", async () => {
    await threeGuilds();
    const played = await bot.music.play({
      guildId: PLAYING,
      voiceChannelId: VOICE,
      textChannelId: "71",
      query: "pretender",
      requester: dee,
      skipplay: true,
    });
    if (!("undo" in played) || !played.undo) throw new Error("nothing to undo");
    await until("Pretender starts", () => bot.started.some((s) => s.title === "Pretender"));
    const request = globalThis.fetch;
    // The node goes away at the moment it is asked for the cut song.
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === "PATCH" && String(init.body).includes('"encoded":"')) fake.stop();
      return request(url, init);
    }) as typeof fetch;
    try {
      await bot.music.undo(PLAYING, played.undo).catch(() => {});
      await away();
    } finally {
      globalThis.fetch = request;
    }
    await bot.music.flush();
    await bot.kill();
    await startNode();
    bot = await startBot(port, snapshots);
    await until("Lemon plays", () => bot.started.some((s) => s.guildId === PLAYING), 8000);
    expect(bot.started.find((s) => s.guildId === PLAYING)).toMatchObject({ title: "Lemon", recovered: true });
    expect(fake.player(PLAYING)?.position).toBeGreaterThanOrEqual(60_000);
  }, 15_000);

  test("an edit while the node is away is there after a restart of the Bot (#216)", async () => {
    await threeGuilds();
    await bot.music.flush();
    fake.stop();
    await away();
    expect(await bot.music.clear(PLAYING)).toBe(true);
    await bot.music.flush();
    await bot.kill();
    await startNode();
    bot = await startBot(port, snapshots);
    await until("Lemon plays", () => fake.player(PLAYING)?.track?.info.title === "Lemon", 8000);
    expect(bot.music.status(PLAYING)?.queue).toEqual([]);
    expect(fake.player(PLAYING)?.position).toBeGreaterThanOrEqual(60_000);
  }, 15_000);

  test("a song the node refuses is dropped alone: the next one plays from its start", async () => {
    await threeGuilds();
    await restartInto([400]);
    await until("Idol plays", () => fake.player(PLAYING)?.track?.info.title === "Idol", 8000);
    expect(fake.player(PLAYING)?.position).toBeLessThan(5000);
    await until("the Dashboard sees it play", async () => (await stateOf(PLAYING))?.recovering === undefined);
    expect(await stateOf(PLAYING)).toMatchObject({ paused: false, twentyFourSeven: true, queue: [] });
  }, 15_000);

  test("a refused song with nothing queued: the Bot waits with 24/7 on, and leaves without it", async () => {
    await threeGuilds();
    await bot.music.clear(PLAYING);
    await bot.music.flush();
    await bot.kill();
    fake.stop();
    await startNode({ refusals: { [PLAYING]: [400], [PAUSED]: [400] } });
    bot = await startBot(port, snapshots);
    await until("the other one leaves", () => bot.left.includes(PAUSED), 8000);
    await until("an Idle Player", async () => {
      const state = await stateOf(PLAYING);
      return state && state.recovering === undefined && state.current === null;
    });
    expect((await snapshots.all()).map((s) => s.guildId)).not.toContain(PAUSED);
    expect(await bot.play(PLAYING, "idol")).toMatchObject({ kind: "started" });
  }, 15_000);
});

describe("a Bot that starts while Lavalink is away (#209)", () => {
  test("its Players come back when the node does, however long that takes, and a paused one paused", async () => {
    await threeGuilds();
    await bot.music.flush();
    await bot.kill();
    fake.stop();
    bot = await startBot(port, snapshots);
    await until("12 tries", () => bot.tries() >= 12);
    await startNode();
    await until("Lemon plays", () => fake.player(PLAYING)?.track?.info.title === "Lemon");
    await until("Gurenge is there", () => fake.player(PAUSED)?.track?.info.title === "Gurenge");
    await Bun.sleep(100);
    expect(bot.music.status(PLAYING)?.queue.map((t) => t.title)).toEqual(["Idol"]);
    expect(fake.player(PAUSED)?.paused).toBe(true);
    expect(bot.music.status(PAUSED)?.paused).toBe(true);
    expect((await stateOf(PAUSED))?.paused).toBe(true);
  }, 15_000);

  test("a node that goes away in the middle of Queue Recovery does not lose the queues", async () => {
    await threeGuilds();
    await bot.music.flush();
    await bot.kill();
    fake.stop();
    await startNode();
    bot = await startBot(port, snapshots);
    await until("the first Player is being restored", () => bot.lavalink.players.size > 0);
    fake.stop();
    await away();
    await Bun.sleep(300);
    await startNode();
    await until("Lemon plays", () => fake.player(PLAYING)?.track?.info.title === "Lemon");
    await until("Gurenge is there", () => fake.player(PAUSED)?.track?.info.title === "Gurenge");
    expect(bot.music.status(PLAYING)?.queue.map((t) => t.title)).toEqual(["Idol"]);
  }, 15_000);
});
