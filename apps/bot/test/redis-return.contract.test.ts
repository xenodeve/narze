import { afterEach, beforeEach, expect, test } from "bun:test";
import { type FakeLavalink, startFakeLavalink } from "@narze/fake-lavalink";
import { Channels, type GuildEvent, GuildEventTypes, type PlayerState, RedisKeys } from "@narze/shared";
import Redis from "ioredis";
import type { LavalinkManager } from "lavalink-client";
import { startRedisLink } from "../../../packages/shared/test/redis-link";
import { createGuildRegistry, type GuildVoiceSnapshot } from "../src/guild-registry";
import { createLavalink } from "../src/lavalink";
import { createMusic, type Music } from "../src/music/music";
import { createPlayerPublisher } from "../src/music/player-state";
import { watchRedis } from "../src/redis-watch";
import { detectRuntimeMode } from "../src/runtime-mode";

const STAYS = "966000000000000001";
const LEAVES = "966000000000000002";
const GUILDS = [STAYS, LEAVES];
const VOICE = "72";
const dee = { id: "500000000000000001", name: "Dee", avatarUrl: null };
const REDIS_URL = process.env.REDIS_URL ?? "";
const CATALOG = ["Lemon", "Idol"].map((title) => ({
  title,
  author: "Artist",
  uri: `https://music.youtube.com/watch?v=${title.toLowerCase()}`,
  lengthMs: 240_000,
}));
const guild = (id: string): GuildVoiceSnapshot => ({ id, memberCount: 3, ownerId: dee.id, voice: [[dee.id, VOICE]] });

/** Everyone else's way to the same Redis; the outage is the Bot's. */
let redis: Redis;
let link: Awaited<ReturnType<typeof startRedisLink>>;
let fake: FakeLavalink;
let lavalink: LavalinkManager;
let bot: Redis;
let music: Music;
let discordReady: boolean;
let told: string[];
let close: () => Promise<unknown>;

const stateOf = async (guildId: string): Promise<PlayerState | null> =>
  JSON.parse((await redis.get(RedisKeys.playerState(guildId))) ?? "null");
const titleOf = async (guildId: string) => (await stateOf(guildId))?.current?.title;
const everything = () => [
  RedisKeys.botGuilds,
  RedisKeys.botMemberCounts,
  RedisKeys.botGuildOwners,
  ...GUILDS.flatMap((g) => [
    RedisKeys.playerState(g),
    RedisKeys.playerSummary(g),
    RedisKeys.voiceStates(g),
    RedisKeys.voiceChannels(g),
  ]),
];

async function until(what: string, ok: () => unknown, ms = 4000): Promise<void> {
  const end = Date.now() + ms;
  while (!(await ok())) {
    if (Date.now() > end) throw new Error(`never happened: ${what}`);
    await Bun.sleep(10);
  }
}

beforeEach(async () => {
  redis = new Redis(REDIS_URL);
  await redis.del(everything());
  link = await startRedisLink(REDIS_URL);
  fake = await startFakeLavalink({ password: "pw", catalog: CATALOG });
  lavalink = createLavalink({
    host: "127.0.0.1",
    port: fake.port,
    password: "pw",
    sendToShard: () => {},
    client: { id: "1100000000000000001", username: "narze-test" },
  });
  await lavalink.init({ id: "1100000000000000001", username: "narze-test" });
  await until("the node", () => lavalink.nodeManager.leastUsedNodes()[0]?.info);
  const connected = (await detectRuntimeMode(link.url, 1500)).redis;
  if (!connected) throw new Error("no Redis");
  bot = connected;
  const publisher = createPlayerPublisher(bot);
  const registry = createGuildRegistry(bot);
  music = createMusic({ lavalink, publisher, announce: async () => {} });
  discordReady = true;
  watchRedis({
    redis: bot,
    registry,
    publisher,
    music,
    guilds: () => (discordReady ? GUILDS.map(guild) : null),
    channels: () => registry.voiceChannels(STAYS, [{ id: VOICE, name: "Lounge", members: [] }]),
    log: { log: () => {}, warn: () => {} },
  });
  await registry.replace(GUILDS.map(guild));
  for (const [guildId, query] of [
    [STAYS, "lemon"],
    [STAYS, "idol"],
    [LEAVES, "lemon"],
  ] as const)
    await music.play({ guildId, voiceChannelId: VOICE, textChannelId: "73", query, requester: dee });
  await until("both play", async () => (await titleOf(STAYS)) === "Lemon" && (await titleOf(LEAVES)) === "Lemon");
  told = [];
  const listener = redis.duplicate();
  await listener.subscribe(Channels.guildEvents, Channels.botKeysWritten);
  listener.on("message", (channel, raw) => {
    if (channel === Channels.botKeysWritten) return void told.push("written");
    const event = JSON.parse(raw) as GuildEvent;
    if (GUILDS.includes(event.guildId)) told.push(`${event.type} ${event.guildId}`);
  });
  close = () => listener.quit();
});

afterEach(async () => {
  bot.disconnect();
  link.stop();
  lavalink.removeAllListeners();
  lavalink.nodeManager.leastUsedNodes()[0]?.disconnect();
  fake.stop();
  await close();
  await redis.del(everything());
  await redis.quit();
});

/** The song changes in one Guild and the Player leaves the other, while nothing reaches Redis. */
async function outage(): Promise<void> {
  link.cut();
  await until("the Bot sees it", () => bot.status !== "ready");
  await music.skip(STAYS);
  await until("Idol plays", () => music.status(STAYS)?.current?.title === "Idol");
  await music.leave(LEAVES);
  await Bun.sleep(300);
  expect(await titleOf(STAYS)).toBe("Lemon");
}

for (const lost of [false, true]) {
  test(`after a Redis outage the song, the servers and who is in voice are right again (${lost ? "an empty Redis" : "its data kept"}) (#209)`, async () => {
    await outage();
    if (lost) await redis.del(everything());
    link.restore();
    await until("the Backend is told", () => told.includes("written"), 8000);

    expect(await titleOf(STAYS)).toBe("Idol");
    expect(await stateOf(LEAVES)).toBeNull();
    expect((await redis.smembers(RedisKeys.botGuilds)).toSorted()).toEqual(GUILDS);
    expect(await redis.hgetall(RedisKeys.voiceStates(STAYS))).toEqual({ [dee.id]: VOICE });
    expect(await redis.hget(RedisKeys.botGuildOwners, STAYS)).toBe(dee.id);
    expect(await redis.get(RedisKeys.voiceChannels(STAYS))).toContain("Lounge");
    // Last, so whoever reads because of it finds all of it.
    expect(told.at(-1)).toBe("written");
    expect(told).toContain(`${GuildEventTypes.playerState} ${STAYS}`);
    if (!lost) expect(told).toContain(`${GuildEventTypes.playerGone} ${LEAVES}`);
  }, 15_000);
}

test("Redis that returns before Discord is ready does not empty the list of servers (#209)", async () => {
  discordReady = false;
  link.cut();
  await until("the Bot sees it", () => bot.status !== "ready");
  link.restore();
  await until("the Bot is back", () => bot.status === "ready", 8000);
  await Bun.sleep(200);
  expect((await redis.smembers(RedisKeys.botGuilds)).toSorted()).toEqual(GUILDS);
  expect(told).toEqual([]);
}, 15_000);

test("a command is answered in time while Redis is away, also with a publish on its way when it went (#211)", async () => {
  /** Discord takes no answer after 3 s. */
  const answered = async (what: Promise<unknown>) =>
    Promise.race([what.then(() => true), Bun.sleep(3000).then(() => false)]);
  link.mute();
  const first = music.setVolume(STAYS, 30);
  await until("the publish has reached Redis", async () => (await stateOf(STAYS))?.volume === 30);
  link.cut();
  await until("the Bot sees it", () => bot.status !== "ready");
  expect(await answered(first)).toBe(true);
  expect(
    await answered(
      music.play({ guildId: STAYS, voiceChannelId: VOICE, textChannelId: "73", query: "idol", requester: dee }),
    ),
  ).toBe(true);

  // Long enough for the tries to be seconds apart.
  await Bun.sleep(6000);
  expect(await answered(music.setVolume(STAYS, 40))).toBe(true);
  link.restore();
  await until("the Backend is told", () => told.includes("written"), 12_000);
  expect(await stateOf(STAYS)).toMatchObject({ volume: 40, queue: [{ title: "Idol" }, { title: "Idol" }] });
}, 40_000);
