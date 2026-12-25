import { setFakeDiscordUser } from "@narze/fake-discord";
import {
  Channels,
  DEFAULT_REDIS_URL,
  GuildEventTypes,
  type GuildSong,
  type ListeningSession,
  PlayerCommandSchema,
  type PlayerState,
  RedisKeys,
  sessionEvent,
} from "@narze/shared";
import { expect, type Page, test } from "@playwright/test";
import Redis from "ioredis";
import { currentGuild, signInThroughPopup } from "./support";

/** The small faults the redesign's reviews found (#212), each as its own test. */
const G = "962000000000000001";
const VOICE = "962000000000000093";
const mew = { id: "499820000000000001", username: "mew", globalName: "Mew" };
const requester = { id: mew.id, name: "Mew", avatarUrl: null };
const redis = new Redis(process.env.REDIS_URL ?? DEFAULT_REDIS_URL);
const bot = redis.duplicate();
let answer: { ok: boolean; error?: string; undo?: string } = { ok: true };
let revision = 0;
const EPOCH = `small-faults-${Date.now()}`;

const event = (type: string, data: unknown) =>
  redis.publish(
    Channels.guildEvents,
    JSON.stringify({ type, guildId: G, revision, sequence: revision, ts: Date.now(), data }),
  );
const lemon = {
  uri: "https://www.youtube.com/watch?v=lemon",
  source: "youtubemusic" as const,
  title: "Lemon",
  author: "Kenshi Yonezu",
  durationMs: 240_000,
  artworkUrl: null,
  requester,
};
async function plays(over: Partial<PlayerState> = {}): Promise<void> {
  revision += 1;
  const state: PlayerState = {
    guildId: G,
    current: lemon,
    positionMs: 0,
    syncedAt: Date.now(),
    paused: false,
    volume: 15,
    loop: "off",
    twentyFourSeven: false,
    queue: [],
    revision,
    epoch: EPOCH,
    lastSeekAt: null,
    voiceChannelId: VOICE,
    ...over,
  };
  await redis.set(RedisKeys.playerState(G), JSON.stringify(state));
  await event(GuildEventTypes.playerState, state);
}
async function summary(title: string): Promise<void> {
  const data = { playing: true, queueLength: 0, voiceChannelId: VOICE, title };
  await redis.set(RedisKeys.playerSummary(G), JSON.stringify(data));
  await event(GuildEventTypes.playerSummary, data);
}
const signIn = async (page: Page, owner = false) => {
  await setFakeDiscordUser(mew, [{ id: G, name: "Small Club", icon: null, owner }]);
  await signInThroughPopup(page, "Mew");
};
/** Signs in with the server chosen, as the pages outside the song page need. */
const enter = async (page: Page, owner = false) => {
  await signIn(page, owner);
  await page.goto(`/guilds/${G}`);
  await expect(currentGuild(page)).toContainText("Small Club");
};
const servers = (page: Page) => page.getByRole("navigation", { name: "เซิร์ฟเวอร์ของคุณ" });

test.beforeAll(async () => {
  await redis.sadd(RedisKeys.botGuilds, G);
  await bot.subscribe(Channels.botCommands);
  bot.on("message", (_channel, raw) => {
    const command = PlayerCommandSchema.parse(JSON.parse(raw));
    if (command.guildId !== G) return;
    void redis.publish(Channels.botCommandResults, JSON.stringify({ id: command.id, ...answer }));
  });
});
test.beforeEach(async () => {
  answer = { ok: true };
  await redis.del(RedisKeys.playerState(G), RedisKeys.playerSummary(G), RedisKeys.voiceStates(G));
});
test.afterAll(async () => {
  await redis.srem(RedisKeys.botGuilds, G);
  await redis.del(RedisKeys.playerState(G), RedisKeys.playerSummary(G), RedisKeys.voiceStates(G));
  await bot.quit();
  await redis.quit();
});

test("1: a song played again right after itself is a second row in the past songs", async ({ page }) => {
  await redis.hset(RedisKeys.voiceStates(G), mew.id, VOICE);
  const played = (id: string, ago: number): GuildSong => ({
    id,
    title: "Lemon",
    author: lemon.author,
    uri: lemon.uri,
    thumbnail: null,
    durationMs: lemon.durationMs,
    playedAt: Date.now() - ago,
    requester,
  });
  let songs = [played("first", 240_000)];
  await page.route(`**/api/guilds/${G}/songs?**`, (route) => route.fulfill({ json: { songs, next: null } }));
  await plays({ positionMs: 230_000, startedAt: Date.now() - 230_000 });
  await enter(page);
  await page.goto("/sessions");
  await expect(page.getByTestId("timeline-now")).toContainText("Lemon");
  const rows = page.getByTestId("timeline-song");
  await expect(rows).toHaveCount(0);
  // Longer than the wait for the song that was playing when the page opened.
  await page.waitForTimeout(3000);

  songs = [played("second", 0), ...songs];
  await plays({ positionMs: 0, startedAt: Date.now() });
  await expect(rows).toHaveCount(1, { timeout: 5000 });
});

test("2: an owner outside voice is told of both ways to choose a voice channel, away from the song page", async ({
  page,
}) => {
  answer = { ok: false, error: "voice-channel-required" };
  await enter(page, true);
  await page.goto("/search");
  await page.getByRole("searchbox", { name: "ค้นหาเพลง ศิลปิน หรืออัลบั้ม" }).fill(lemon.uri);
  await page.getByRole("button", { name: "เล่นลิงก์นี้" }).click();
  await expect(page.getByText("เข้าห้องเสียงก่อน หรือเลือกห้องให้บอทที่หน้าเพลง")).toBeVisible();
});

test("4: a slow answer for the server list does not undo news that came meanwhile", async ({ page }) => {
  await signIn(page);
  let read = () => {};
  const answered = new Promise<void>((done) => {
    read = done;
  });
  await page.route("**/api/me/guilds", async (route) => {
    const response = await route.fetch();
    read();
    await new Promise((done) => setTimeout(done, 3000));
    await route.fulfill({ response });
  });
  await page.goto("/library");
  await answered;
  await page.waitForTimeout(1500);
  await summary("Newer Song");
  await expect(servers(page).getByRole("button", { name: /Small Club/ })).toBeVisible({ timeout: 6000 });
  await expect(servers(page)).toContainText("Newer Song");
});

test("5: an open session page has the songs that started while it loaded or was offline", async ({ page }) => {
  await signIn(page);
  const id = `${G}-1700000000000`;
  const start = Date.now() - 600_000;
  const heard = (title: string, n: number) => ({
    title,
    author: "Narze Test",
    uri: `https://www.youtube.com/watch?v=${title}`,
    thumbnail: null,
    durationMs: 200_000,
    playedAt: start + n * 200_000,
    requester,
  });
  const session = (...titles: string[]): ListeningSession => ({
    id,
    guildId: G,
    guildName: "Small Club",
    channelId: VOICE,
    startTime: start,
    endTime: null,
    isActive: true,
    tracks: titles.map(heard),
    participants: [{ ...requester, joinedAt: start }],
  });
  let stored = session("One");
  let slow = 3000;
  await page.route(`**/api/sessions/${id}`, async (route) => {
    const json = stored;
    await new Promise((done) => setTimeout(done, slow));
    await route.fulfill({ json });
  });
  let close = async () => {};
  await page.routeWebSocket(/socket\.io/, (ws) => {
    ws.connectToServer();
    close = () => ws.close();
  });
  const asked = page.waitForRequest(`**/api/sessions/${id}`);
  await page.goto(`/sessions/${id}`);
  await asked;
  await page.waitForTimeout(1500);
  stored = session("One", "Two");
  await event(GuildEventTypes.sessionUpdate, sessionEvent(stored));
  const rows = page.getByTestId("session-track");
  await expect(rows).toHaveText([/One/, /Two/], { timeout: 6000 });

  slow = 0;
  stored = session("One", "Two", "Three");
  await close();
  await expect(rows).toHaveText([/One/, /Two/, /Three/], { timeout: 8000 });
});

test("5: a session page shows the answer that came, also when a later one failed", async ({ page }) => {
  await signIn(page);
  const id = `${G}-1700000000001`;
  let asked = 0;
  await page.route(`**/api/sessions/${id}`, async (route) => {
    asked += 1;
    // The page asks again once it is connected; that one fails first.
    if (asked > 1) return route.fulfill({ status: 500, json: {} });
    await new Promise((done) => setTimeout(done, 3000));
    return route.fulfill({
      json: {
        id,
        guildId: G,
        guildName: "Small Club",
        channelId: VOICE,
        startTime: 1_700_000_000_000,
        endTime: 1_700_000_600_000,
        isActive: false,
        tracks: [],
        participants: [{ ...requester, joinedAt: 1_700_000_000_000 }],
      } satisfies ListeningSession,
    });
  });
  await page.goto(`/sessions/${id}`);
  await expect.poll(() => asked).toBeGreaterThan(1);
  await expect(page.getByRole("heading", { name: "Small Club" })).toBeVisible({ timeout: 8000 });
});

test("8: who may only watch is offered no way to play a link, an album or a whole playlist", async ({ page }) => {
  await plays();
  const at = "2026-12-25T00:00:00+00:00";
  await page.route("**/api/catalog/album/a1", (route) =>
    route.fulfill({
      json: {
        album: {
          id: "a1",
          name: "Bootleg",
          artistName: "Kenshi Yonezu",
          imageUrl: null,
          spotifyUrl: "https://open.spotify.com/album/a1",
        },
        tracks: [],
      },
    }),
  );
  await page.route("**/api/library/playlists/p1", (route) =>
    route.fulfill({
      json: {
        id: "p1",
        name: "Mine",
        description: null,
        thumbnail: null,
        sourcePlatform: "youtube",
        sourceUrl: "https://www.youtube.com/playlist?list=p1",
        tracks: [],
        updatedAt: at,
      },
    }),
  );
  await enter(page);
  await page.goto("/search");
  await expect(page.getByText("เข้าห้องเสียงก่อนถึงจะเริ่มเล่นได้").first()).toBeVisible();
  await page.getByRole("searchbox", { name: "ค้นหาเพลง ศิลปิน หรืออัลบั้ม" }).fill(lemon.uri);
  await page.waitForTimeout(500);
  await expect(page.getByRole("button", { name: "เล่นลิงก์นี้" })).toHaveCount(0);

  await page.goto("/album/a1");
  await expect(page.getByRole("heading", { name: "Bootleg" })).toBeVisible();
  await expect(page.getByRole("button", { name: "เล่นทั้งอัลบั้ม" })).toHaveCount(0);

  await page.goto("/library/p1");
  await expect(page.getByRole("heading", { name: "Mine" })).toBeVisible();
  await expect(page.getByRole("button", { name: "เล่นทั้งหมด" })).toBeDisabled();
});

test("8: who may play keeps the button while it is not known yet", async ({ page }) => {
  await plays();
  await enter(page, true);
  let release = () => {};
  const held = new Promise<void>((done) => {
    release = done;
  });
  await page.route(`**/api/guilds/${G}/player`, async (route) => {
    await held;
    await route.fallback();
  });
  await page.goto("/search");
  await page.getByRole("searchbox", { name: "ค้นหาเพลง ศิลปิน หรืออัลบั้ม" }).fill(lemon.uri);
  const link = page.getByRole("button", { name: "เล่นลิงก์นี้" });
  await expect(link).toBeVisible();
  // The Player is told of before the answer about the permission is there.
  const news = async (title: string) => {
    await expect(async () => {
      await plays({ current: { ...lemon, uri: `${lemon.uri}-${title}`, title } });
      await expect(page.getByText(title).first()).toBeVisible({ timeout: 500 });
    }).toPass();
  };
  await news("News One");
  // Now, not in a while: the answer would bring it back.
  expect(await link.count()).toBe(1);
  release();
  await expect(link).toBeVisible();
});

test("8: a song's row keeps its buttons too while it is not known yet", async ({ page }) => {
  await plays();
  await enter(page, true);
  const song = {
    title: "Idol",
    artist: "YOASOBI",
    duration: 213_000,
    thumbnail: null,
    uri: "https://www.youtube.com/watch?v=idol",
    likedAt: "2026-12-25T00:00:00+00:00",
  };
  await page.route("**/api/library/likes", (route) => route.fulfill({ json: [song] }));
  let release = () => {};
  const held = new Promise<void>((done) => {
    release = done;
  });
  await page.route(`**/api/guilds/${G}/player`, async (route) => {
    await held;
    await route.fallback();
  });
  await page.goto("/library");
  const row = page.getByTestId("library-track");
  await expect(row).toContainText("Idol");
  // The row says so only once the Player is known.
  await expect(async () => {
    await plays({ queue: [{ ...lemon, uri: song.uri, title: "Idol" }] });
    await expect(row).toContainText("คิว", { timeout: 500 });
  }).toPass();
  expect(await row.getByRole("button", { name: "เพิ่ม Idol ต่อคิว" }).count()).toBe(1);
  release();
});

test("9: pressing undo by keyboard keeps the keyboard on the page", async ({ page }) => {
  await redis.hset(RedisKeys.voiceStates(G), mew.id, VOICE);
  answer = { ok: true, undo: "u1" };
  await enter(page);
  await page.goto("/search");
  await page.getByRole("searchbox", { name: "ค้นหาเพลง ศิลปิน หรืออัลบั้ม" }).fill(lemon.uri);
  await page.getByRole("button", { name: "เล่นลิงก์นี้" }).click();
  const undo = page.getByRole("button", { name: "เลิกทำ" });
  await undo.focus();
  await page.keyboard.press("Enter");
  await expect(undo).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe("MAIN");
});

/** The code of the live connection cannot be had while `away`; `failed` counts the tries. */
async function noSocketCode(page: Page) {
  const net = { failed: 0, away: true };
  await page.route("**/_next/static/**/*.js*", async (route) => {
    const response = await route.fetch();
    if (net.away && (await response.text()).includes("xhr poll error")) {
      net.failed += 1;
      return route.abort();
    }
    return route.fulfill({ response });
  });
  return net;
}

test("11: a part of the page opened before the next try does not keep the start of the connection from the others", async ({
  page,
}) => {
  await signIn(page);
  await summary("Old Song");
  const net = await noSocketCode(page);
  await page.goto("/sessions");
  await expect(servers(page)).toContainText("Old Song");
  // Right after a try that failed, so that the next one is seconds away.
  const tries = net.failed;
  await expect.poll(() => net.failed, { intervals: [20], timeout: 10_000 }).toBeGreaterThan(tries);
  await page.waitForTimeout(200);
  net.away = false;
  // Nobody hears this one: the list has it only when it reads again as the connection starts.
  await summary("Live Song");
  await page.getByText("ที่ฉันฟัง", { exact: true }).click();
  await expect(servers(page)).toContainText("Live Song", { timeout: 8000 });
});

test("12: a session that ends without a song leaves the open list", async ({ page }) => {
  await signIn(page);
  const start = Date.now() - 600_000;
  const session: ListeningSession = {
    id: `${G}-1700000000001`,
    guildId: G,
    guildName: "Small Club",
    channelId: VOICE,
    startTime: start,
    endTime: null,
    isActive: true,
    tracks: [],
    participants: [{ ...requester, joinedAt: start }],
  };
  const { track: _, ...listed } = sessionEvent(session);
  await page.route("**/api/sessions", (route) => route.fulfill({ json: [listed] }));
  await page.goto("/sessions?view=mine");
  const card = page.getByTestId("session-card");
  await expect(card).toHaveCount(1);
  await expect(async () => {
    await event(GuildEventTypes.sessionEnd, sessionEvent({ ...session, isActive: false, endTime: Date.now() }));
    await expect(card).toHaveCount(0, { timeout: 500 });
  }).toPass({ timeout: 6000 });
});

test("12: a session that ends while the list is read again is not live in it", async ({ page }) => {
  await signIn(page);
  const start = Date.now() - 600_000;
  const session: ListeningSession = {
    id: `${G}-1700000000002`,
    guildId: G,
    guildName: "Small Club",
    channelId: VOICE,
    startTime: start,
    endTime: null,
    isActive: true,
    tracks: [{ ...lemon, thumbnail: null, playedAt: start }],
    participants: [{ ...requester, joinedAt: start }],
  };
  const { track: _, ...listed } = sessionEvent(session);
  let release = () => {};
  const held = new Promise<void>((done) => {
    release = done;
  });
  await page.route("**/api/sessions**", async (route) => {
    // What a search finds was read before the end, and arrives after it.
    if (new URL(route.request().url()).searchParams.has("q")) await held;
    await route.fulfill({ json: [listed] });
  });
  await page.goto("/sessions?view=mine");
  const live = page.getByTestId("session-card").getByText("Live");
  await expect(live).toHaveCount(1);
  const asked = page.waitForRequest(/api\/sessions\?q=/);
  await page.getByRole("searchbox", { name: "ค้นหาเซสชัน" }).fill("small");
  await asked;
  await expect(async () => {
    await event(GuildEventTypes.sessionEnd, sessionEvent({ ...session, isActive: false, endTime: Date.now() }));
    await expect(live).toHaveCount(0, { timeout: 500 });
  }).toPass({ timeout: 6000 });
  const answered = page.waitForResponse(/api\/sessions\?q=/);
  release();
  await answered;
  await page.waitForTimeout(500);
  await expect(page.getByTestId("session-card")).toHaveCount(1);
  expect(await live.count()).toBe(0);
});

test("11: the live connection comes back by itself after its code failed to load once", async ({ page }) => {
  await signIn(page);
  // Away until the page has given up on it, also if it asks twice in a row.
  const net = await noSocketCode(page);
  await page.goto("/library");
  await expect(servers(page).getByRole("button", { name: /Small Club/ })).toBeVisible();
  await expect.poll(() => net.failed).toBeGreaterThan(0);
  await page.waitForTimeout(1500);
  net.away = false;
  await page.waitForTimeout(5000);
  await summary("Live Song");
  await expect(servers(page)).toContainText("Live Song");
});
