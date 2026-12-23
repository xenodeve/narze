import "reflect-metadata";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { connect, createServer, type Socket as TcpSocket } from "node:net";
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
import { createApp } from "../src/app";

const REDIS_URL = process.env.REDIS_URL ?? DEFAULT_REDIS_URL;
/** The Bot's own connections, which the outage does not touch. */
const redis = new Redis(REDIS_URL);
const botSide = new Redis(REDIS_URL);
const GUILD = "927000000000000001";
const owner = { id: "327000000000000001", username: "owner209", globalName: "Owner" };

/** The Backend's way to Redis, which a test can cut: the shared Redis itself keeps running. */
async function startRedisLink() {
  const target = new URL(REDIS_URL);
  const open = new Set<TcpSocket>();
  let up = true;
  const server = createServer((near) => {
    if (!up) return near.destroy();
    const far = connect(Number(target.port || 6379), target.hostname);
    for (const [from, to] of [
      [near, far],
      [far, near],
    ] as const) {
      open.add(from);
      from.on("error", () => from.destroy());
      from.on("close", () => {
        open.delete(from);
        to.destroy();
      });
      from.pipe(to);
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  const url = new URL(REDIS_URL);
  url.hostname = "127.0.0.1";
  url.port = String(port);
  return {
    url: url.toString(),
    cut() {
      up = false;
      for (const socket of open) socket.destroy();
    },
    restore() {
      up = true;
    },
    stop: () => server.close(),
  };
}

let link: Awaited<ReturnType<typeof startRedisLink>>;
let discord: Awaited<ReturnType<typeof startFakeDiscord>>;
let app: INestApplication;
let url: string;
let session: FakeSession;

const supabase = localSupabase();
const authorization = () => ({ authorization: `Bearer ${session.access_token}` });
const within = <T>(ms: number, wanted: Promise<T>) => Promise.race([wanted, Bun.sleep(ms).then(() => null)]);

const announce = async (title: string, revision: number) => {
  const state: PlayerState = {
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
  await redis.set(RedisKeys.playerState(GUILD), JSON.stringify(state));
  const event: GuildEvent = {
    type: GuildEventTypes.playerState,
    guildId: GUILD,
    revision,
    sequence: revision,
    ts: Date.now(),
    data: state,
  };
  await redis.publish(Channels.guildEvents, JSON.stringify(event));
};

const shownTitle = async () => {
  const res = await fetch(`${url}/api/guilds/${GUILD}/player`, { headers: authorization() });
  return ((await res.json()) as { state: PlayerState | null }).state?.current?.title;
};

beforeAll(async () => {
  link = await startRedisLink();
  discord = await startFakeDiscord({ port: FAKE_DISCORD_PORT, hostname: "0.0.0.0" });
  app = await createApp({
    redisUrl: link.url,
    dashboardOrigin: "http://localhost:3000",
    supabase,
    discordApiUrl: `http://127.0.0.1:${FAKE_DISCORD_PORT}/api/v10`,
  });
  await app.listen(0);
  url = await app.getUrl();
  await redis.sadd(RedisKeys.botGuilds, GUILD);
  await redis.del(RedisKeys.playerState(GUILD));
  await botSide.subscribe(Channels.botCommands);
  botSide.on("message", (_channel, raw) => {
    const { id, guildId } = JSON.parse(raw) as { id: string; guildId: string };
    if (guildId === GUILD) void redis.publish(Channels.botCommandResults, JSON.stringify({ id, ok: true }));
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
  discord?.stop();
  if (session) {
    const admin = createClient(supabase.url, supabase.secretKey, { auth: { persistSession: false } });
    await admin.auth.admin.deleteUser(session.user.id);
  }
  await redis.srem(RedisKeys.botGuilds, GUILD);
  await redis.del(RedisKeys.playerState(GUILD));
  await botSide.quit();
  await redis.quit();
});

describe("Redis drops and returns under a running Backend (#209)", () => {
  test("events, Bot status and command answers arrive again, and a song missed meanwhile is shown", async () => {
    const socket = io(url, { transports: ["websocket"], auth: { token: session.access_token } });
    try {
      await new Promise((resolve) => socket.once(SocketEvents.sessionReady, resolve));
      await announce("before", 1);
      await Bun.sleep(50);
      expect(await shownTitle()).toBe("before");

      const readAgain = new Promise((resolve) => socket.once(SocketEvents.sessionReady, () => resolve("told")));
      const online = new Promise<BotStatusPayload>((resolve) =>
        socket.on(SocketEvents.botStatus, (p: BotStatusPayload) => {
          if (p.status === "online") resolve(p);
        }),
      );
      link.cut();
      await announce("during", 2);
      await Bun.sleep(300);
      link.restore();

      const beat: BotHeartbeat = { botId: owner.id, at: Date.now(), mode: "connected", guilds: 1, version: "t" };
      const beating = setInterval(() => void redis.publish(Channels.botHeartbeat, JSON.stringify(beat)), 100);
      const status = await within(5000, online);
      clearInterval(beating);
      expect(status).toMatchObject({ status: "online" });

      // No event will say it again until the song changes: the open tab has to read it.
      expect(await within(1000, readAgain)).toBe("told");
      expect(await shownTitle()).toBe("during");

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
