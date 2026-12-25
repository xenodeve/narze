import "reflect-metadata";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { startFakeDiscord } from "@narze/fake-discord";
import {
  FAKE_DISCORD_PORT,
  type FakeSession,
  type LocalSupabase,
  localSupabase,
  signInWithFakeDiscord,
} from "@narze/fake-discord/supabase-local";
import {
  Channels,
  DEFAULT_REDIS_URL,
  type GuildEvent,
  GuildEventTypes,
  type GuildSummary,
  type PlayerSummary,
  RedisKeys,
  SocketEvents,
} from "@narze/shared";
import type { INestApplication } from "@nestjs/common";
import { createClient } from "@supabase/supabase-js";
import Redis from "ioredis";
import { io, type Socket } from "socket.io-client";
import { createApp } from "../src/app";

const REDIS_URL = process.env.REDIS_URL ?? DEFAULT_REDIS_URL;
const redis = new Redis(REDIS_URL);
const G_OWNED = "920000000000000001";
const G_MEMBER = "920000000000000002";
const G_WITHOUT_BOT = "920000000000000003";
const alice = { id: "300000000000000001", username: "alice", globalName: "Alice" };
const bob = { id: "300000000000000002", username: "bob", globalName: "Bob" };
const aliceGuilds = [
  { id: G_OWNED, name: "Alice home", icon: null, owner: true },
  { id: G_MEMBER, name: "Shared", icon: null, owner: false },
  { id: G_WITHOUT_BOT, name: "No bot here", icon: null, owner: false },
];

let supabase: LocalSupabase;
let discord: Awaited<ReturnType<typeof startFakeDiscord>>;
let app: INestApplication;
let url: string;
let aliceSession: FakeSession;

const api = (path: string, init: RequestInit & { token?: string } = {}) =>
  fetch(`${url}${path}`, {
    ...init,
    headers: {
      "content-type": "application/json",
      ...(init.token ? { authorization: `Bearer ${init.token}` } : {}),
    },
  });

const db = () => createClient(supabase.url, supabase.secretKey, { auth: { persistSession: false } });

beforeAll(async () => {
  supabase = localSupabase();
  discord = await startFakeDiscord({ port: FAKE_DISCORD_PORT, hostname: "0.0.0.0" });
  app = await createApp({
    redisUrl: REDIS_URL,
    dashboardOrigin: "http://localhost:3000",
    supabase,
    discordApiUrl: `http://127.0.0.1:${FAKE_DISCORD_PORT}/api/v10`,
  });
  await app.listen(0);
  url = await app.getUrl();
  await redis.del(RedisKeys.voiceStates(G_MEMBER), RedisKeys.playerSummary(G_MEMBER), RedisKeys.playerSummary(G_OWNED));
  await redis.sadd(RedisKeys.botGuilds, G_OWNED, G_MEMBER);
  await redis.hset(RedisKeys.botMemberCounts, G_OWNED, 12);
  aliceSession = await signInWithFakeDiscord(supabase, alice, aliceGuilds);
}, 60_000);

afterAll(async () => {
  await app?.close();
  discord?.stop();
  await redis.srem(RedisKeys.botGuilds, G_OWNED, G_MEMBER);
  await redis.hdel(RedisKeys.botMemberCounts, G_OWNED);
  await redis.del(RedisKeys.voiceStates(G_MEMBER), RedisKeys.playerSummary(G_MEMBER), RedisKeys.playerSummary(G_OWNED));
  await redis.quit();
});

function sync(session: FakeSession, body: Record<string, unknown> = {}) {
  return api("/api/me/sync", {
    method: "POST",
    token: session.access_token,
    body: JSON.stringify({ providerToken: session.provider_token, ...body }),
  });
}

describe("signing in and listing servers (#99)", () => {
  test("sync stores the user and answers only Mutual Guilds, with permission badges", async () => {
    expect((await sync(aliceSession)).status).toBe(204);
    const res = await api("/api/me/guilds", { token: aliceSession.access_token });
    const guilds = (await res.json()) as GuildSummary[];
    expect(guilds.map((g) => [g.id, g.badge, g.memberCount])).toEqual([
      [G_OWNED, "owner", 12],
      [G_MEMBER, "view-only", null],
    ]);
    const { data } = await db().from("users").select("discord_id, name").eq("discord_id", alice.id).single();
    expect(data).toEqual({ discord_id: alice.id, name: "Alice" });
  });

  test("a user who signs in from several windows at the same moment gets in from each of them (#226)", async () => {
    for (let round = 0; round < 5; round++) {
      const answers = await Promise.all(Array.from({ length: 4 }, () => sync(aliceSession)));
      expect(answers.map((res) => res.status)).toEqual([204, 204, 204, 204]);
    }
    const res = await api("/api/me/guilds", { token: aliceSession.access_token });
    expect(((await res.json()) as GuildSummary[]).map((g) => g.id)).toEqual([G_OWNED, G_MEMBER]);
  });

  test("the same goes for a user's first sign-in ever (#226)", async () => {
    for (let round = 0; round < 30; round++) {
      const { error } = await db().from("users").delete().eq("discord_id", alice.id);
      expect(error).toBeNull();
      const answers = await Promise.all([sync(aliceSession), sync(aliceSession)]);
      expect(answers.map((res) => res.status)).toEqual([204, 204]);
    }
  }, 20_000);

  test("a request without a valid token is refused", async () => {
    expect((await api("/api/me/guilds")).status).toBe(401);
    expect((await api("/api/me/guilds", { token: "not-a-jwt" })).status).toBe(401);
  });

  test("a Discord ID in the body or query is never taken as identity", async () => {
    await sync(aliceSession, { discordId: bob.id });
    const res = await api(`/api/me/guilds?discordId=${bob.id}`, { token: aliceSession.access_token });
    const guilds = (await res.json()) as GuildSummary[];
    expect(guilds.map((g) => g.id)).toEqual([G_OWNED, G_MEMBER]);
    const { data } = await db().from("users").select("discord_id").eq("discord_id", bob.id);
    expect(data).toEqual([]);
  });

  test("a provider token that belongs to someone else is refused", async () => {
    const bobSession = await signInWithFakeDiscord(supabase, bob, []);
    const res = await sync({ ...aliceSession, provider_token: bobSession.provider_token });
    expect(res.status).toBe(403);
  });

  test("a Discord failure while listing guilds answers 502 and keeps the stored snapshot", async () => {
    const failing = await signInWithFakeDiscord(supabase, alice, aliceGuilds, { guildsStatus: 429 });
    expect((await sync(failing)).status).toBe(502);
    const res = await api("/api/me/guilds", { token: aliceSession.access_token });
    expect(((await res.json()) as GuildSummary[]).map((g) => g.id)).toEqual([G_OWNED, G_MEMBER]);
  });

  test("a member in the Bot's voice channel is badged In Voice", async () => {
    const summary: PlayerSummary = { playing: true, queueLength: 2, voiceChannelId: "77", title: "Lemon" };
    await redis.set(RedisKeys.playerSummary(G_MEMBER), JSON.stringify(summary));
    await redis.hset(RedisKeys.voiceStates(G_MEMBER), alice.id, "77");
    const res = await api("/api/me/guilds", { token: aliceSession.access_token });
    const member = ((await res.json()) as GuildSummary[]).find((g) => g.id === G_MEMBER);
    expect(member).toMatchObject({ playing: true, queueLength: 2, badge: "in-voice", title: "Lemon" });
    await redis.del(RedisKeys.playerSummary(G_MEMBER), RedisKeys.voiceStates(G_MEMBER));
  });

  test("a Bot that sends no song title gives a row without one (#207)", async () => {
    await redis.set(
      RedisKeys.playerSummary(G_MEMBER),
      JSON.stringify({ playing: true, queueLength: 0, voiceChannelId: "77" } satisfies PlayerSummary),
    );
    const res = await api("/api/me/guilds", { token: aliceSession.access_token });
    const member = ((await res.json()) as GuildSummary[]).find((g) => g.id === G_MEMBER);
    expect(member).toMatchObject({ playing: true });
    expect(member).not.toHaveProperty("title");
    await redis.del(RedisKeys.playerSummary(G_MEMBER));
  });

  test("a summary says whether the signed-in user is in voice there, and nothing about anyone else (#193)", async () => {
    const inVoice = async (path = "/api/me/guilds") => {
      const res = await api(path, { token: aliceSession.access_token });
      return ((await res.json()) as GuildSummary[]).map((g) => [g.id, g.inVoice]);
    };
    // Bob alone in voice changes nothing for Alice, not even when she names him.
    await redis.hset(RedisKeys.voiceStates(G_MEMBER), bob.id, "77");
    const nowhere = [
      [G_OWNED, false],
      [G_MEMBER, false],
    ];
    expect(await inVoice()).toEqual(nowhere);
    expect(await inVoice(`/api/me/guilds?discordId=${bob.id}`)).toEqual(nowhere);
    // In any channel, whether or not the Bot plays there.
    await redis.hset(RedisKeys.voiceStates(G_MEMBER), alice.id, "78");
    expect(await inVoice()).toEqual([
      [G_OWNED, false],
      [G_MEMBER, true],
    ]);
    await redis.del(RedisKeys.voiceStates(G_MEMBER));
  });
});

function connect(token: string): Promise<Socket> {
  const socket = io(url, { transports: ["websocket"], auth: { token } });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("socket not ready within 3s")), 3000);
    socket.once(SocketEvents.sessionReady, () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.once("connect_error", (error) => {
      clearTimeout(timer);
      socket.close();
      reject(error);
    });
  });
}

async function activeOf(discordId: string): Promise<boolean> {
  const { data } = await db().from("users").select("active").eq("discord_id", discordId).single();
  return data?.active ?? false;
}

async function eventually(check: () => Promise<boolean>, ms = 3000): Promise<boolean> {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (await check()) return true;
    await Bun.sleep(50);
  }
  return false;
}

describe("live server list and Presence over the socket (#99)", () => {
  test("a Player change in a Mutual Guild reaches the user's socket as a guild summary", async () => {
    const socket = await connect(aliceSession.access_token);
    const update = new Promise<GuildSummary>((resolve) => socket.on(SocketEvents.guildSummary, resolve));
    const summary: PlayerSummary = { playing: true, queueLength: 3, voiceChannelId: "88", title: "Idol" };
    await redis.set(RedisKeys.playerSummary(G_OWNED), JSON.stringify(summary));
    const event: GuildEvent = {
      type: GuildEventTypes.playerSummary,
      guildId: G_OWNED,
      revision: 1,
      sequence: 1,
      ts: Date.now(),
      data: summary,
    };
    await redis.publish(Channels.guildEvents, JSON.stringify(event));
    expect(await update).toMatchObject({
      id: G_OWNED,
      playing: true,
      queueLength: 3,
      badge: "owner",
      inVoice: false,
      title: "Idol",
    });
    socket.close();
  });

  test("a Player that is gone takes its song off the user's server list (#209)", async () => {
    const socket = await connect(aliceSession.access_token);
    const update = new Promise<GuildSummary>((resolve) => socket.on(SocketEvents.guildSummary, resolve));
    await redis.del(RedisKeys.playerSummary(G_OWNED));
    const event: GuildEvent = {
      type: GuildEventTypes.playerGone,
      guildId: G_OWNED,
      revision: 0,
      sequence: 2,
      ts: Date.now(),
      data: null,
    };
    await redis.publish(Channels.guildEvents, JSON.stringify(event));
    const summary = await update;
    expect(summary).toMatchObject({ id: G_OWNED, playing: false, queueLength: 0, badge: "owner" });
    expect(summary.title).toBeUndefined();
    socket.close();
  });

  test("a socket without a valid token is turned away", async () => {
    await expect(connect("not-a-jwt")).rejects.toThrow("unauthorized");
  });

  test("Presence counts tabs: the user stays active until the last tab closes", async () => {
    const first = await connect(aliceSession.access_token);
    const second = await connect(aliceSession.access_token);
    expect(await eventually(() => activeOf(alice.id))).toBe(true);
    first.close();
    await Bun.sleep(200);
    expect(await activeOf(alice.id)).toBe(true);
    second.close();
    expect(await eventually(async () => !(await activeOf(alice.id)))).toBe(true);
  });

  test("after Sign Out the Backend refuses the old token", async () => {
    const session = await signInWithFakeDiscord(supabase, alice, aliceGuilds);
    expect((await api("/api/me/guilds", { token: session.access_token })).status).toBe(200);
    const out = await fetch(`${supabase.url}/auth/v1/logout?scope=local`, {
      method: "POST",
      headers: { apikey: supabase.publishableKey, authorization: `Bearer ${session.access_token}` },
    });
    expect(out.status).toBe(204);
    expect((await api("/api/me/guilds", { token: session.access_token })).status).toBe(401);
  });
});
