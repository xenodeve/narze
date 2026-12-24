import "reflect-metadata";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { startFakeDiscord } from "@narze/fake-discord";
import {
  FAKE_DISCORD_PORT,
  type FakeSession,
  localSupabase,
  signInWithFakeDiscord,
} from "@narze/fake-discord/supabase-local";
import {
  type BotHeartbeat,
  type BotStatusPayload,
  Channels,
  DEFAULT_REDIS_URL,
  type GuildEvent,
  GuildEventTypes,
  type PlayerState,
  RedisKeys,
  SocketEvents,
} from "@narze/shared";
import type { INestApplication } from "@nestjs/common";
import { createClient } from "@supabase/supabase-js";
import Redis from "ioredis";
import { io } from "socket.io-client";
import { startRedisLink } from "../../../packages/shared/test/redis-link";
import { createGuildRegistry } from "../../bot/src/guild-registry";
import { createPlayerPublisher } from "../../bot/src/music/player-state";
import { watchRedis } from "../../bot/src/redis-watch";
import { detectRuntimeMode, subscriberOf } from "../../bot/src/runtime-mode";
import { createApp } from "../src/app";

const REDIS_URL = process.env.REDIS_URL ?? DEFAULT_REDIS_URL;
/** What is really in Redis, outage or not. */
const redis = new Redis(REDIS_URL);
const GUILD = "927000000000000001";
const owner = { id: "327000000000000001", username: "owner209", globalName: "Owner" };

let link: Awaited<ReturnType<typeof startRedisLink>>;
/** The Bot has one Redis with the Backend, so an outage is one for both. */
let botLink: Awaited<ReturnType<typeof startRedisLink>>;
let bot: Redis;
let botEar: Redis;
let playing: PlayerState;
let discord: Awaited<ReturnType<typeof startFakeDiscord>>;
let app: INestApplication;
let url: string;
let session: FakeSession;

const supabase = localSupabase();
const authorization = () => ({ authorization: `Bearer ${session.access_token}` });
const within = <T>(ms: number, wanted: Promise<T>) => Promise.race([wanted, Bun.sleep(ms).then(() => null)]);

/** The Bot's Player has another song: published as the Bot does, which an outage refuses. */
const announce = async (title: string, revision: number) => {
  playing = {
    guildId: GUILD,
    current: {
      uri: `https://music.youtube.com/watch?v=${title}`,
      source: "youtubemusic",
      title,
      author: "A",
      durationMs: 200_000,
      artworkUrl: null,
      requester: { id: owner.id, name: "Owner", avatarUrl: null },
    },
    positionMs: 0,
    syncedAt: Date.now(),
    paused: false,
    volume: 15,
    loop: "off",
    twentyFourSeven: false,
    queue: [],
    revision,
    epoch: "boot-a",
    lastSeekAt: null,
    voiceChannelId: "80",
  };
  await createPlayerPublisher(bot).publish(playing);
};

/** This Guild's keys, as after a Redis that comes back without its data. */
const forget = () =>
  redis
    .multi()
    .srem(RedisKeys.botGuilds, GUILD)
    .hdel(RedisKeys.botMemberCounts, GUILD)
    .hdel(RedisKeys.botGuildOwners, GUILD)
    .del(RedisKeys.playerState(GUILD), RedisKeys.playerSummary(GUILD))
    .exec();

const shownTitle = async () => {
  const res = await fetch(`${url}/api/guilds/${GUILD}/player`, { headers: authorization() });
  return ((await res.json()) as { state: PlayerState | null }).state?.current?.title;
};

beforeAll(async () => {
  link = await startRedisLink(REDIS_URL);
  botLink = await startRedisLink(REDIS_URL);
  discord = await startFakeDiscord({ port: FAKE_DISCORD_PORT, hostname: "0.0.0.0" });
  app = await createApp({
    redisUrl: link.url,
    dashboardOrigin: "http://localhost:3000",
    supabase,
    discordApiUrl: `http://127.0.0.1:${FAKE_DISCORD_PORT}/api/v10`,
  });
  await app.listen(0);
  url = await app.getUrl();
  const connected = (await detectRuntimeMode(botLink.url, 1500)).redis;
  if (!connected) throw new Error("no Redis");
  bot = connected;
  const registry = createGuildRegistry(bot);
  const publisher = createPlayerPublisher(bot);
  // This database is the developer's too: only this Guild is written, never the whole list.
  const write = () => registry.add({ id: GUILD, memberCount: 2, ownerId: owner.id, voice: [] });
  watchRedis({
    redis: bot,
    registry: { replace: write },
    publisher: { sweep: async () => {} },
    music: { guildIds: () => [GUILD], republish: () => publisher.publish(playing) },
    guilds: () => [],
    channels: async () => {},
    log: { log: () => {}, warn: console.warn },
  });
  await write();
  await redis.del(RedisKeys.playerState(GUILD));
  botEar = subscriberOf(bot);
  await botEar.subscribe(Channels.botCommands);
  botEar.on("message", (_channel, raw) => {
    const { id, guildId } = JSON.parse(raw) as { id: string; guildId: string };
    if (guildId === GUILD) void bot.publish(Channels.botCommandResults, JSON.stringify({ id, ok: true }));
  });
  session = await signInWithFakeDiscord(supabase, owner, [{ id: GUILD, name: "Outage", icon: null, owner: true }]);
  const sync = await fetch(`${url}/api/me/sync`, {
    method: "POST",
    headers: { ...authorization(), "content-type": "application/json" },
    body: JSON.stringify({ providerToken: session.provider_token }),
  });
  if (sync.status !== 204) throw new Error(`sync ${sync.status}`);
}, 60_000);

afterAll(async () => {
  link?.restore();
  await app?.close();
  link?.stop();
  bot?.disconnect();
  botEar?.disconnect();
  botLink?.stop();
  discord?.stop();
  if (session) {
    const admin = createClient(supabase.url, supabase.secretKey, { auth: { persistSession: false } });
    await admin.auth.admin.deleteUser(session.user.id);
  }
  await forget();
  await redis.quit();
});

describe("Redis drops and returns under a running Bot and Backend (#209)", () => {
  test("events, Bot status and command answers arrive again, and a song missed meanwhile is shown", async () => {
    const socket = io(url, { transports: ["websocket"], auth: { token: session.access_token } });
    try {
      await new Promise((resolve) => socket.once(SocketEvents.sessionReady, resolve));
      await announce("before", 1);
      await Bun.sleep(50);
      expect(await shownTitle()).toBe("before");

      const readAgain = new Promise<string>((resolve) =>
        socket.on(SocketEvents.sessionReady, async () => {
          const title = await shownTitle().catch(() => undefined);
          if (title) resolve(title);
        }),
      );
      const online = new Promise<BotStatusPayload>((resolve) =>
        socket.on(SocketEvents.botStatus, (p: BotStatusPayload) => {
          if (p.status === "online") resolve(p);
        }),
      );
      link.cut();
      botLink.cut();
      while (bot.status === "ready") await Bun.sleep(5);
      // Not `.rejects`: on a busy machine it took up to 65 s to see a refusal that comes in 0.2 s (Bun waits inside it).
      const during = await announce("during", 2).then(
        () => "written",
        () => "refused",
      );
      expect(during).toBe("refused");
      await Bun.sleep(300);
      await forget();
      const told = new Promise((resolve) => socket.once(SocketEvents.sessionReady, () => resolve("told")));
      link.restore();

      const beat: BotHeartbeat = { botId: owner.id, at: Date.now(), mode: "connected", guilds: 1, version: "t" };
      const beating = setInterval(() => void redis.publish(Channels.botHeartbeat, JSON.stringify(beat)), 100);
      const status = await within(5000, online);
      clearInterval(beating);
      expect(status).toMatchObject({ status: "online" });

      expect(await within(1000, told)).toBe("told");

      // The Bot returns after the Backend: only now is there something right to read, and the tab is told again.
      botLink.restore();
      expect(await within(8000, readAgain)).toBe("during");

      const live = new Promise<GuildEvent>((resolve) => socket.once(SocketEvents.playerEvent, resolve));
      await announce("after", 3);
      expect(await within(2000, live)).toMatchObject({ type: GuildEventTypes.playerState, revision: 3 });
      expect(
        await socket.timeout(6000).emitWithAck(SocketEvents.playerCommand, {
          guildId: GUILD,
          command: { action: "volume", volume: 40 },
          token: session.access_token,
        }),
      ).toEqual({ ok: true });
    } finally {
      socket.close();
    }
  }, 20_000);
});
