import "reflect-metadata";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { setFakeDiscordUser, startFakeDiscord } from "@narze/fake-discord";
import {
  FAKE_DISCORD_PORT,
  type FakeSession,
  localSupabase,
  signInWithFakeDiscord,
} from "@narze/fake-discord/supabase-local";
import {
  DEFAULT_REDIS_URL,
  type GuildSongPage,
  GuildSongPageSchema,
  GuildSongSchema,
  type PlayerSummary,
  type PublishedVoiceChannelList,
  RedisKeys,
  type TopSong,
  TopSongSchema,
  trackKey,
  type VoiceMostPlayed,
  VoiceMostPlayedSchema,
} from "@narze/shared";
import type { INestApplication } from "@nestjs/common";
import { createClient } from "@supabase/supabase-js";
import Redis from "ioredis";
import { createApp } from "../src/app";

const G = "361000000000000001";
const OTHER_G = "361000000000000002";
const ann = { id: "361000000000000101", username: "ann195", globalName: "Ann" };
const ben = { id: "361000000000000102", username: "ben195", globalName: "Ben" };
/** In the other Guild only. */
const cat = { id: "361000000000000103", username: "cat195", globalName: "Cat" };
/** Plays from Discord and never opened the Dashboard: no users row, no choice. */
const dan = { id: "361000000000000104", name: "Dan", avatarUrl: null };
const asAnn = { id: ann.id, name: "Ann", avatarUrl: null };
const asBen = { id: ben.id, name: "Ben of G", avatarUrl: "https://cdn.discordapp.com/avatars/ben195.png" };
const LOUNGE = "361000000000000201";
const STAGE = "361000000000000202";
const HIDDEN = "361000000000000203";

const supabase = localSupabase();
const admin = createClient(supabase.url, supabase.secretKey, { auth: { persistSession: false } });
const redisUrl = process.env.REDIS_URL ?? DEFAULT_REDIS_URL;
const redis = new Redis(redisUrl);

let discord: Awaited<ReturnType<typeof startFakeDiscord>>;
let app: INestApplication;
let url: string;
let annSession: FakeSession;
let benSession: FakeSession;
let catSession: FakeSession;
/** The first moment whose songs may be shown. */
let start: number;

const call = (session: FakeSession | null, path: string, init: RequestInit = {}) =>
  fetch(`${url}${path}`, {
    ...init,
    headers: {
      "content-type": "application/json",
      ...(session ? { authorization: `Bearer ${session.access_token}` } : {}),
    },
  });
const share = (session: FakeSession, body: unknown) =>
  call(session, "/api/me/song-sharing", { method: "PUT", body: JSON.stringify(body) });
const songs = async (session: FakeSession, query = ""): Promise<GuildSongPage> => {
  const res = await call(session, `/api/guilds/${G}/songs${query}`);
  expect(res.status).toBe(200);
  return GuildSongPageSchema.parse(await res.json());
};
const titles = (page: GuildSongPage) => page.songs.map((s) => s.title);

interface Play {
  title: string;
  at: number;
  by?: { id: string; name: string; avatarUrl: string | null };
  visible?: boolean | null;
  uri?: string;
}
let sessions = 0;
/** A Listening Session with these songs, as the Bot writes it (#194). */
async function played(guildId: string, plays: Play[]): Promise<void> {
  const id = `${guildId}-${++sessions}`;
  const { error } = await admin.from("listening_sessions").insert({
    id,
    guild_id: guildId,
    guild_name: "Songs Club",
    start_time: start,
    is_active: false,
    end_time: start + 1,
    track_count: plays.length,
  });
  if (error) throw new Error(error.message);
  const { error: tracksError } = await admin.from("listening_session_tracks").insert(
    plays.map(({ title, at, uri, by = asAnn, visible = true }, seq) => ({
      session_id: id,
      seq,
      guild_id: guildId,
      title,
      author: "YOASOBI",
      uri: uri ?? `https://x.test/${title}`,
      thumbnail: null,
      duration_ms: 1000,
      played_at: at,
      requester_id: by.id,
      requester_name: by.name,
      requester_avatar_url: by.avatarUrl,
      channel_visible: visible,
    })),
  );
  if (tracksError) throw new Error(tracksError.message);
}

async function signIn(user: typeof ann, guildId: string): Promise<FakeSession> {
  const guilds = [{ id: guildId, name: "Songs Club", icon: null, owner: false }];
  await setFakeDiscordUser(user, guilds);
  const session = await signInWithFakeDiscord(supabase, user, guilds);
  const sync = await call(session, "/api/me/sync", {
    method: "POST",
    body: JSON.stringify({ providerToken: session.provider_token }),
  });
  if (sync.status !== 204) throw new Error(`sync ${sync.status}`);
  return session;
}

const forget = async () => {
  await admin.from("listening_sessions").delete().in("guild_id", [G, OTHER_G]);
  await admin.from("play_history").delete().eq("guild_id", G);
  await admin.from("play_history").delete().eq("discord_id", ann.id);
  await admin.from("song_sharing").delete().in("discord_id", [ann.id, ben.id, cat.id]);
  await redis.del(RedisKeys.voiceStates(G), RedisKeys.voiceChannels(G), RedisKeys.playerSummary(G));
};

beforeAll(async () => {
  discord = await startFakeDiscord({ port: FAKE_DISCORD_PORT, hostname: "0.0.0.0" });
  await redis.sadd(RedisKeys.botGuilds, G, OTHER_G);
  app = await createApp({
    redisUrl,
    dashboardOrigin: "http://localhost:3000",
    supabase,
    discordApiUrl: `http://127.0.0.1:${FAKE_DISCORD_PORT}/api/v10`,
  });
  await app.listen(0);
  url = await app.getUrl();
  annSession = await signIn(ann, G);
  benSession = await signIn(ben, G);
  catSession = await signIn(cat, OTHER_G);
  const { data, error } = await admin.from("guild_songs_start").select("played_from").single();
  if (error) throw new Error(error.message);
  start = Number(data.played_from);
}, 60_000);

beforeEach(forget);
afterEach(forget);
afterAll(async () => {
  await redis.srem(RedisKeys.botGuilds, G, OTHER_G);
  await redis.quit();
  await app?.close();
  discord?.stop();
});

describe("a Guild's songs, for its members (#195)", () => {
  test("newest first, with who played each and when; nothing else is told", async () => {
    await played(G, [
      { title: "Idol", at: start + 1 },
      { title: "Yoru", at: start + 2, by: asBen },
      { title: "Idol", at: start + 3, by: dan },
    ]);
    const res = await call(benSession, `/api/guilds/${G}/songs`);
    const page = (await res.json()) as GuildSongPage;
    for (const song of page.songs) GuildSongSchema.strict().parse(song);
    expect(page.next).toBeNull();
    expect(page.songs.map((s) => [s.title, s.playedAt - start, s.requester])).toEqual([
      ["Idol", 3, dan],
      ["Yoru", 2, asBen],
      ["Idol", 1, asAnn],
    ]);
    expect(new Set(page.songs.map((s) => s.id)).size).toBe(3);
  });

  test("never one from a hidden or unknown channel, from before the feature, or from another Guild", async () => {
    await played(G, [
      { title: "too-old", at: start - 1 },
      { title: "first-shown", at: start },
      { title: "hidden", at: start + 2, visible: false },
      { title: "unknown", at: start + 3, visible: null },
    ]);
    await played(OTHER_G, [{ title: "elsewhere", at: start + 4 }]);
    expect(titles(await songs(annSession))).toEqual(["first-shown"]);
  });

  test("with sharing off, my songs stay and nothing about me is in the answer, old songs included", async () => {
    await played(G, [
      { title: "Idol", at: start + 1, by: asBen },
      { title: "Yoru", at: start + 2 },
    ]);
    expect((await share(benSession, { shared: false })).status).toBe(200);
    await played(G, [{ title: "Gunjou", at: start + 3, by: asBen }]);
    for (const viewer of [annSession, benSession]) {
      const body = await (await call(viewer, `/api/guilds/${G}/songs`)).text();
      for (const trace of [ben.id, asBen.name, "ben195"]) expect(body).not.toContain(trace);
      expect((JSON.parse(body) as GuildSongPage).songs.map((s) => [s.title, s.requester])).toEqual([
        ["Gunjou", null],
        ["Yoru", asAnn],
        ["Idol", null],
      ]);
    }
    await share(benSession, { shared: true });
    expect((await songs(annSession)).songs.map((s) => s.requester?.id)).toEqual([ben.id, ann.id, ben.id]);
  });

  test("someone who is not a member is refused, like a visitor", async () => {
    for (const path of [`guilds/${G}/songs`, `guilds/${G}/voice-most-played`, `history/top?guildId=${G}`]) {
      expect((await call(catSession, `/api/${path}`)).status).toBe(403);
      expect((await call(null, `/api/${path}`)).status).toBe(401);
    }
  });
});

describe("a Guild's most played songs, for its members (#195)", () => {
  const top = async (session: FakeSession, limit = 20): Promise<TopSong[]> => {
    const res = await call(session, `/api/history/top?guildId=${G}&limit=${limit}`);
    expect(res.status).toBe(200);
    return TopSongSchema.strict()
      .array()
      .parse(await res.json());
  };
  const counts = (list: TopSong[]) => list.map((s) => [s.title, s.playCount]);

  test("most plays first, whoever played them; of equals the latest; the newest play describes the song", async () => {
    await played(G, [
      { title: "Lemon", at: start + 1 },
      { title: "Idol", at: start + 2, uri: "https://x.test/old-upload" },
      { title: "Yoru", at: start + 3 },
      { title: "Idol", at: start + 4, by: asBen, uri: "https://x.test/new-upload" },
    ]);
    const list = await top(benSession);
    expect(counts(list)).toEqual([
      ["Idol", 2],
      ["Yoru", 1],
      ["Lemon", 1],
    ]);
    expect(list[0]).toEqual({
      title: "Idol",
      artist: "YOASOBI",
      uri: "https://x.test/new-upload",
      thumbnail: null,
      durationMs: 1000,
      playCount: 2,
    });
    expect(counts(await top(benSession, 1))).toEqual([["Idol", 2]]);
  });

  test("never a song from a hidden or unknown channel, from before the feature, or from another Guild", async () => {
    await played(G, [
      { title: "too-old", at: start - 1 },
      { title: "seen", at: start + 1 },
      { title: "hidden", at: start + 2, visible: false },
      { title: "unknown", at: start + 3, visible: null },
    ]);
    await played(OTHER_G, [{ title: "elsewhere", at: start + 4 }]);
    // Play History counts every one of them: it does not know the channel.
    for (const title of ["too-old", "seen", "hidden", "unknown"]) {
      const { error } = await admin.rpc("record_play", {
        p_guild: G,
        p_user: ann.id,
        p_track: { trackId: trackKey(title, "YOASOBI"), title, artist: "YOASOBI", uri: "https://x.test", source: "x" },
      });
      if (error) throw new Error(error.message);
    }
    expect(counts(await top(benSession))).toEqual([["seen", 1]]);
  });

  test("a song counts when its person turned sharing off, and nobody is named", async () => {
    await played(G, [{ title: "Idol", at: start + 1, by: asBen }]);
    await share(benSession, { shared: false });
    // The answer has no place for a person (strict).
    expect(counts(await top(annSession))).toEqual([["Idol", 1]]);
  });
});

describe("the timeline's pages (#197)", () => {
  test("every song once, in order, while new ones start and several share a moment", async () => {
    await played(
      G,
      Array.from({ length: 7 }, (_, i) => ({ title: `t${i}`, at: start + 10 + Math.floor(i / 3) })),
    );
    const seen: string[] = [];
    let before = "";
    for (let page = 0; page < 10; page++) {
      const { songs: found, next } = await songs(annSession, `?limit=2${before}`);
      seen.push(...found.map((s) => s.title));
      // A song starts between any two pages.
      await played(G, [{ title: `new${page}`, at: start + 100 + page }]);
      if (!next) break;
      before = `&before=${encodeURIComponent(next)}`;
    }
    expect([...seen].sort()).toEqual(["t0", "t1", "t2", "t3", "t4", "t5", "t6"]);
    // Three moments: t6, then t3-t5, then t0-t2.
    expect(seen[0]).toBe("t6");
    expect(seen.slice(1, 4).sort()).toEqual(["t3", "t4", "t5"]);
  });

  test("hidden songs and names stay hidden below the first page", async () => {
    await played(G, [
      { title: "ben-old", at: start + 1, by: asBen },
      { title: "hidden", at: start + 2, visible: false },
      { title: "ann-old", at: start + 3 },
      { title: "newest", at: start + 4 },
    ]);
    const first = await songs(annSession, "?limit=1");
    await share(benSession, { shared: false });
    const rest = await songs(annSession, `?limit=10&before=${first.next}`);
    expect(rest.songs.map((s) => [s.title, s.requester])).toEqual([
      ["ann-old", asAnn],
      ["ben-old", null],
    ]);
    expect(rest.next).toBeNull();
  });

  test("a cursor that is not ours is refused, not read as the first page; the page size has a ceiling", async () => {
    for (const bad of ["", "1", "nope", "1_2", "1_00000000-0000-0000-0000-00000000000g"]) {
      expect((await call(annSession, `/api/guilds/${G}/songs?before=${bad}`)).status).toBe(400);
    }
    await played(
      G,
      Array.from({ length: 51 }, (_, i) => ({ title: `t${i}`, at: start + i })),
    );
    const page = await songs(annSession, "?limit=1000");
    expect(page.songs).toHaveLength(50);
    expect(page.next).not.toBeNull();
  });
});

describe("the sharing setting is each user's own (#195)", () => {
  const mine = async (session: FakeSession) => (await call(session, "/api/me/song-sharing")).json();

  test("on until I turn it off; naming someone else in the request changes nobody but me", async () => {
    expect(await mine(annSession)).toEqual({ shared: true });
    const res = await call(annSession, `/api/me/song-sharing?discordId=${ben.id}`, {
      method: "PUT",
      body: JSON.stringify({ shared: false, discordId: ben.id, discord_id: ben.id }),
    });
    expect(await res.json()).toEqual({ shared: false });
    expect(await mine(annSession)).toEqual({ shared: false });
    expect(await mine(benSession)).toEqual({ shared: true });
  });

  test("a visitor is refused, and anything but true or false changes nothing", async () => {
    expect((await call(null, "/api/me/song-sharing")).status).toBe(401);
    expect((await call(null, "/api/me/song-sharing", { method: "PUT", body: '{"shared":true}' })).status).toBe(401);
    await share(annSession, { shared: false });
    for (const bad of [{}, { shared: "true" }, { shared: null }])
      expect((await share(annSession, bad)).status).toBe(400);
    expect(await mine(annSession)).toEqual({ shared: false });
  });

  test("signing in again keeps it", async () => {
    await share(benSession, { shared: false });
    benSession = await signIn(ben, G);
    expect(await mine(benSession)).toEqual({ shared: false });
  });
});

describe("what the people in the voice channel play most here (#196)", () => {
  const most = async (session: FakeSession): Promise<VoiceMostPlayed[]> => {
    const res = await call(session, `/api/guilds/${G}/voice-most-played`);
    expect(res.status).toBe(200);
    return VoiceMostPlayedSchema.strict()
      .array()
      .parse(await res.json());
  };
  const publish = (list: PublishedVoiceChannelList) => redis.set(RedisKeys.voiceChannels(G), JSON.stringify(list));
  /** Channels every member can see. */
  const channels = (list: PublishedVoiceChannelList) =>
    publish(list.map((channel) => ({ ...channel, visibleToEveryMember: true })));
  const botIn = (voiceChannelId: string | null) =>
    redis.set(
      RedisKeys.playerSummary(G),
      JSON.stringify({ playing: true, queueLength: 0, voiceChannelId } satisfies PlayerSummary),
    );
  const found = (list: VoiceMostPlayed[]) => list.map((m) => [m.person.id, m.title, m.playCount]);

  test("each person once, with the song they played most in this Guild; of equals, the latest", async () => {
    await channels([{ id: LOUNGE, name: "Lounge", members: [asBen, asAnn, dan] }]);
    await redis.hset(RedisKeys.voiceStates(G), ann.id, LOUNGE);
    await played(G, [
      { title: "Idol", at: start + 1, uri: "https://x.test/old-upload" },
      { title: "Yoru", at: start + 2 },
      { title: "Idol", at: start + 3, uri: "https://x.test/new-upload" },
      { title: "Lemon", at: start + 4, by: asBen },
      { title: "Gunjou", at: start + 5, by: asBen },
    ]);
    // Dan has played nothing here yet, so there is no song to show for him.
    const list = await most(annSession);
    expect(found(list)).toEqual([
      [ben.id, "Gunjou", 1],
      [ann.id, "Idol", 2],
    ]);
    expect(list[1]?.uri).toBe("https://x.test/new-upload");
  });

  test("only songs members may see are counted, and only this Guild's", async () => {
    await channels([{ id: LOUNGE, name: "Lounge", members: [asAnn] }]);
    await redis.hset(RedisKeys.voiceStates(G), ann.id, LOUNGE);
    await played(G, [
      { title: "seen", at: start + 1 },
      { title: "hidden", at: start + 2, visible: false },
      { title: "hidden", at: start + 3, visible: false },
      { title: "unknown", at: start + 4, visible: null },
      { title: "unknown", at: start + 5, visible: null },
      { title: "too-old", at: start - 2 },
      { title: "too-old", at: start - 1 },
    ]);
    await played(OTHER_G, [
      { title: "elsewhere", at: start + 6 },
      { title: "elsewhere", at: start + 7 },
    ]);
    expect(found(await most(annSession))).toEqual([[ann.id, "seen", 1]]);
  });

  test("my own channel comes before the Bot's; without one, the Bot's; with neither, nothing", async () => {
    await channels([
      { id: LOUNGE, name: "Lounge", members: [asAnn] },
      { id: STAGE, name: "Stage", members: [asBen] },
    ]);
    await played(G, [
      { title: "Idol", at: start + 1 },
      { title: "Lemon", at: start + 2, by: asBen },
    ]);
    expect(await most(annSession)).toEqual([]);
    await botIn(STAGE);
    expect(found(await most(annSession))).toEqual([[ben.id, "Lemon", 1]]);
    await redis.hset(RedisKeys.voiceStates(G), ann.id, LOUNGE);
    expect(found(await most(annSession))).toEqual([[ann.id, "Idol", 1]]);
  });

  test("a hidden channel answers nothing, for the people in it and for everyone else", async () => {
    // As the Bot publishes it: every voice state, but only the channels members can see.
    await channels([{ id: LOUNGE, name: "Lounge", members: [] }]);
    await played(G, [{ title: "Lemon", at: start + 1, by: asBen }]);
    await redis.hset(RedisKeys.voiceStates(G), ben.id, HIDDEN);
    await botIn(HIDDEN);
    expect(await most(annSession)).toEqual([]);
    expect(await most(benSession)).toEqual([]);
  });

  test("neither does one hidden from a single role, or one the Bot said nothing about", async () => {
    await played(G, [{ title: "Lemon", at: start + 1, by: asBen }]);
    await redis.hset(RedisKeys.voiceStates(G), ben.id, STAGE);
    await botIn(STAGE);
    const stage = { id: STAGE, name: "Stage", members: [asBen] };
    for (const said of [{ visibleToEveryMember: false }, {}]) {
      await publish([{ ...stage, ...said }]);
      expect(await most(annSession)).toEqual([]);
      expect(await most(benSession)).toEqual([]);
    }
    await channels([stage]);
    expect(found(await most(annSession))).toEqual([[ben.id, "Lemon", 1]]);
  });

  test("someone who turned sharing off is not in the answer at all", async () => {
    await channels([{ id: LOUNGE, name: "Lounge", members: [asAnn, asBen] }]);
    await redis.hset(RedisKeys.voiceStates(G), ann.id, LOUNGE);
    await played(G, [
      { title: "Idol", at: start + 1 },
      { title: "Lemon", at: start + 2, by: asBen },
    ]);
    await share(benSession, { shared: false });
    const body = await (await call(annSession, `/api/guilds/${G}/voice-most-played`)).text();
    for (const trace of [ben.id, asBen.name, "ben195", "Lemon"]) expect(body).not.toContain(trace);
    expect(found(JSON.parse(body))).toEqual([[ann.id, "Idol", 1]]);
  });
});

test("neither a visitor nor a signed-in user reads any of it from the database", async () => {
  const client = (headers: Record<string, string> = {}) =>
    createClient(supabase.url, supabase.publishableKey, { auth: { persistSession: false }, global: { headers } });
  for (const db of [client(), client({ authorization: `Bearer ${annSession.access_token}` })]) {
    const refused = { code: "42501" };
    expect((await db.from("guild_songs").select("title")).error).toMatchObject(refused);
    expect((await db.from("guild_songs_start").select("played_from")).error).toMatchObject(refused);
    expect((await db.from("song_sharing").select("shared")).error).toMatchObject(refused);
    expect((await db.from("song_sharing").insert({ discord_id: ben.id, shared: true })).error).toMatchObject(refused);
    expect((await db.rpc("guild_songs_page", { p_guild: G, p_limit: 1 })).error).toMatchObject(refused);
    expect((await db.rpc("guild_most_played", { p_guild: G, p_users: [ann.id] })).error).toMatchObject(refused);
    expect((await db.rpc("guild_top_played", { p_guild: G, p_limit: 1 })).error).toMatchObject(refused);
  }
});
