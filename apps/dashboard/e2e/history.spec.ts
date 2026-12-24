import { setFakeDiscordUser } from "@narze/fake-discord";
import { localSupabase } from "@narze/fake-discord/supabase-local";
import {
  Channels,
  DEFAULT_REDIS_URL,
  GuildEventTypes,
  type GuildSong,
  type PlayerCommand,
  PlayerCommandSchema,
  type PlayerState,
  RedisKeys,
} from "@narze/shared";
import { expect, type Page, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import Redis from "ioredis";
import { RECORD, started } from "./recorder";
import { currentGuild, moving, signInThroughPopup } from "./support";

const G_A = "957000000000000001";
const G_B = "957000000000000002";
const VOICE = "96";
const fah = { id: "499810000000000001", username: "fah", globalName: "Fah" };
/** Plays from Discord, and turned sharing off. */
const shy = { id: "499810000000000002", name: "Shy Person", avatarUrl: null };
const url = process.env.REDIS_URL ?? DEFAULT_REDIS_URL;
const redis = new Redis(url);
const bot = new Redis(url);
const received: PlayerCommand[] = [];
const supabase = localSupabase();
const db = createClient(supabase.url, supabase.secretKey, { auth: { persistSession: false } });

/** New per run: the Backend drops an older revision of an epoch it has seen. */
const EPOCH = `history-e2e-${Date.now()}`;
let revision = 4000;

const uriOf = (title: string) => `https://music.youtube.com/watch?v=history-${title}`;
const track = (title: string) => ({
  uri: uriOf(title),
  source: "youtubemusic" as const,
  title,
  author: "Narze Test",
  durationMs: 240_000,
  artworkUrl: null,
  requester: { id: fah.id, name: "Fah", avatarUrl: null },
});

/** The Bot's side of the contract: the key, then the event. */
async function publish(title: string | null, queue: string[] = []): Promise<void> {
  revision += 1;
  const state: PlayerState = {
    guildId: G_A,
    current: title === null ? null : track(title),
    positionMs: 10_000,
    syncedAt: Date.now(),
    paused: false,
    volume: 15,
    loop: "off",
    twentyFourSeven: false,
    queue: queue.map(track),
    revision,
    epoch: EPOCH,
    lastSeekAt: null,
    voiceChannelId: VOICE,
  };
  await redis.set(RedisKeys.playerState(G_A), JSON.stringify(state));
  await redis.set(
    RedisKeys.playerSummary(G_A),
    JSON.stringify({ playing: title !== null, queueLength: queue.length, voiceChannelId: VOICE }),
  );
  await redis.publish(
    Channels.guildEvents,
    JSON.stringify({
      type: GuildEventTypes.playerState,
      guildId: G_A,
      revision,
      sequence: revision,
      ts: Date.now(),
      data: state,
    }),
  );
}

const song = (title: string, playedAt: number): GuildSong => ({
  id: `play-${title}`,
  title,
  author: "Narze Test",
  uri: uriOf(title),
  thumbnail: null,
  durationMs: 240_000,
  playedAt,
  requester: { id: fah.id, name: "Fah", avatarUrl: null },
});

/**
 * Answers a server's songs as the Backend does, from `songs` (newest first, and read at each request).
 * The real one shows nothing from before its migration ran, so past days cannot be seeded; which songs
 * and names it lets through is tested in apps/backend/test/guild-songs.e2e.test.ts.
 */
const serveSongs = (page: Page, guildId: string, songs: GuildSong[], refuse: (before: string | null) => boolean) =>
  page.route(
    (address) => address.pathname === `/api/guilds/${guildId}/songs`,
    async (route) => {
      const query = new URL(route.request().url()).searchParams;
      const before = query.get("before");
      if (refuse(before)) return route.fulfill({ status: 503 });
      const from = before ? songs.findIndex((s) => s.id === before) + 1 : 0;
      const part = songs.slice(from, from + Number(query.get("limit")));
      const more = from + part.length < songs.length;
      await route.fulfill({ json: { songs: part, next: more ? (part.at(-1)?.id ?? null) : null } });
    },
  );
const never = () => false;

test.beforeAll(async () => {
  await redis.sadd(RedisKeys.botGuilds, G_A, G_B);
  await bot.subscribe(Channels.botCommands);
  bot.on("message", (_channel, raw) => {
    const command = PlayerCommandSchema.parse(JSON.parse(raw));
    // bot:commands is shared by every spec's pages: count only this spec's servers.
    if (command.guildId !== G_A && command.guildId !== G_B) return;
    received.push(command);
    void redis.publish(Channels.botCommandResults, JSON.stringify({ id: command.id, ok: true, place: 1 }));
  });
});

const forget = async () => {
  await db.from("listening_sessions").delete().in("guild_id", [G_A, G_B]);
  await db.from("song_sharing").delete().eq("discord_id", shy.id);
};
test.afterAll(async () => {
  await forget();
  await redis.srem(RedisKeys.botGuilds, G_A, G_B);
  await redis.del(RedisKeys.playerState(G_A), RedisKeys.playerSummary(G_A));
  await bot.quit();
  await redis.quit();
});

test.beforeEach(async ({ page }) => {
  received.length = 0;
  await forget();
  await publish(null);
  await setFakeDiscordUser(fah, [
    { id: G_A, name: "Alpha Hall", icon: null, owner: true },
    { id: G_B, name: "Beta Hall", icon: null, owner: true },
  ]);
  await signInThroughPopup(page, "Fah");
});

const days = (page: Page) => page.getByTestId("timeline-day").getByRole("heading", { level: 2 });
const rows = (page: Page) => page.getByTestId("timeline-song");
const card = (page: Page) => page.getByTestId("timeline-now");
/** The titles in the rows, top to bottom; each row's button names its song. */
const titles = (page: Page) =>
  rows(page)
    .getByRole("button")
    .evaluateAll((buttons) => buttons.map((b) => b.getAttribute("aria-label")?.replace(/^เพิ่ม (.*) ต่อคิว$/, "$1") ?? ""));

/** Makes Alpha Hall the Current Guild, then opens History. */
async function openHistory(page: Page): Promise<void> {
  await page.goto(`/guilds/${G_A}`);
  await expect(currentGuild(page)).toContainText("Alpha Hall");
  await page.goto("/sessions");
  await expect(page.getByRole("heading", { name: "เล่นไปแล้ว", level: 1 })).toBeVisible();
}

test.describe("in Bangkok", () => {
  test.use({ timezoneId: "Asia/Bangkok" });

  test("songs are grouped by the user's day, and older ones load on scroll, once each, while new ones start (#197)", async ({
    page,
  }) => {
    // Today began at midnight in Bangkok, which is still yesterday in UTC.
    const HOUR = 3_600_000;
    const today = Math.floor((Date.now() + 7 * HOUR) / (24 * HOUR)) * 24 * HOUR - 7 * HOUR;
    const yesterday = today - 24 * HOUR;
    const songs = [
      song("Midnight", today),
      // More than one page holds, so this day is on two of them.
      ...Array.from({ length: 25 }, (_, i) => song(`Y${i}`, today - (i + 1) * 60_000)),
      ...Array.from({ length: 25 }, (_, i) => song(`Z${i}`, yesterday - (i + 1) * 60_000)),
    ];
    await serveSongs(page, G_A, songs, never);
    await page.setViewportSize({ width: 390, height: 844 });
    await openHistory(page);
    await expect(days(page).first()).toHaveText("วันนี้");
    await expect(rows(page).first()).toContainText("00:00");
    await expect(rows(page).first()).toContainText("ขอโดย Fah");

    // Another song starts, and is saved, while the user is on the way down.
    await rows(page).nth(15).scrollIntoViewIfNeeded();
    songs.unshift(song("Newest", Date.now()));
    await publish("Newest");
    await expect(page.getByTestId("playing-bar")).toContainText("Newest");
    // Saved a moment after it starts; it joins the list once it has ended.
    await page.waitForTimeout(2500);
    await expect(rows(page).first()).toContainText("Midnight");
    await publish(null);
    await expect(rows(page).first()).toContainText("Newest");

    await expect(async () => {
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await expect(page.getByText("ครบแล้ว ไม่มีเพลงเก่ากว่านี้")).toBeVisible({ timeout: 500 });
    }).toPass();
    expect(await titles(page)).toEqual(songs.map((s) => s.title));
    await expect(days(page)).toHaveCount(3);
    await expect(days(page).nth(1)).toHaveText("เมื่อวาน");
    await expect(days(page).nth(2)).toHaveText(/^\d{1,2} \S+ 25\d\d$/);
  });
});

test("on a desktop the now card follows the live song and nothing upcoming is listed; a phone has it in its bar only (#197, #207)", async ({
  page,
}) => {
  const songs = [song("Lemon", Date.now() - 60_000), song("Idol", Date.now() - 120_000)];
  await serveSongs(page, G_A, songs, never);
  await publish("Lemon", ["Yoru"]);
  await openHistory(page);
  await expect(card(page).getByRole("heading", { name: "Lemon" })).toBeVisible();
  // It is in the card, so not below it as well.
  await expect.poll(() => titles(page)).toEqual(["Idol"]);
  await expect(page.getByTestId("queue-column")).toContainText("Yoru");
  await expect(page.getByTestId("page")).not.toContainText("Yoru");

  songs.unshift(song("Yoru", Date.now()));
  await publish("Yoru");
  await expect(card(page).getByRole("heading", { name: "Yoru" })).toBeVisible();
  await expect.poll(() => titles(page)).toEqual(["Lemon", "Idol"]);

  await publish(null);
  await expect(card(page).getByRole("heading", { name: "ยังไม่มีเพลงเล่น" })).toBeVisible();
  await expect.poll(() => titles(page)).toEqual(["Yoru", "Lemon", "Idol"]);

  await publish("Yoru");
  await expect(card(page).getByRole("heading", { name: "Yoru" })).toBeVisible();
  await page.setViewportSize({ width: 320, height: 640 });
  await expect(card(page)).toHaveCount(0);
  await expect(page.getByTestId("playing-bar")).toContainText("Yoru");
  await expect.poll(() => titles(page)).toEqual(["Lemon", "Idol"]);
  for (const target of [rows(page).first().getByRole("button"), page.getByRole("tab", { name: "ห้องนี้" })]) {
    // A pill is 36px tall and takes presses a little beyond its edge.
    const reach = await target.evaluate((el) => {
      const { left, top, width, height } = el.getBoundingClientRect();
      const at = (dx: number, dy: number) =>
        el.contains(document.elementFromPoint(left + width / 2 + dx, top + height / 2 + dy));
      return at(0, -21) && at(0, 21) && at(-21, 0) && at(21, 0);
    });
    expect(reach).toBe(true);
  }
});

for (const [width, height] of [
  [1440, 900],
  [390, 844],
] as const)
  test(`at ${width}px the song that ended joins the list, and only then does anything in it move (#208)`, async ({
    page,
  }) => {
    const songs = ["Lemon", "Idol", "Flower"].map((title, i) => song(title, Date.now() - (i + 1) * 60_000));
    await serveSongs(page, G_A, songs, never);
    await page.setViewportSize({ width, height });
    await page.addInitScript(RECORD);
    await publish("Lemon");
    await openHistory(page);
    await expect.poll(() => titles(page)).toEqual(["Idol", "Flower"]);
    // Past the read that follows a song's start, which finds nothing new.
    await page.waitForTimeout(2500);
    const inList = async () => (await started(page)).filter(([, where]) => where === "timeline-song");
    expect(await inList(), "on load").toEqual([]);

    // Its next state, with the same song.
    await publish("Lemon", ["Yoru"]);
    await expect(page.getByTestId(width > 900 ? "queue-column" : "playing-bar")).toContainText(
      width > 900 ? "Yoru" : "Lemon",
    );
    expect(await inList(), "same song").toEqual([]);

    const from = await rows(page).first().boundingBox();
    songs.unshift(song("Yoru", Date.now()));
    await publish("Yoru");
    await expect(rows(page)).toHaveCount(3);
    expect(await inList(), "the new one and those under it").toEqual(Array(3).fill(["script", "timeline-song"]));
    // Another song before they have arrived.
    songs.unshift(song("Blue", Date.now()));
    await publish("Blue");
    await expect.poll(() => titles(page)).toEqual(["Yoru", "Lemon", "Idol", "Flower"]);
    await expect.poll(async () => (await moving(page)).filter(([, where]) => where === "timeline-song")).toEqual([]);
    // Two rows further down, and nothing left on it.
    expect((await rows(page).nth(2).boundingBox())?.y).toBeCloseTo((from?.y ?? 0) + 128, 0);
    expect(await rows(page).evaluateAll((all) => all.map((el) => getComputedStyle(el).transform))).toEqual(
      Array(4).fill("none"),
    );

    // Taken back while they are on their way: they turn round.
    await publish("Yoru");
    await expect(rows(page)).toHaveCount(5);
    await publish("Blue");
    await expect.poll(() => titles(page)).toEqual(["Yoru", "Lemon", "Idol", "Flower"]);
    await expect.poll(async () => (await moving(page)).filter(([, where]) => where === "timeline-song")).toEqual([]);
    expect((await rows(page).nth(2).boundingBox())?.y).toBeCloseTo((from?.y ?? 0) + 128, 0);
    await started(page);

    await page.emulateMedia({ reducedMotion: "reduce" });
    await publish(null);
    await expect.poll(() => titles(page)).toEqual(["Blue", "Yoru", "Lemon", "Idol", "Flower"]);
    expect(await inList(), "reduced motion").toEqual([]);
  });

for (const reducedMotion of ["no-preference", "reduce"] as const)
  test(`someone reading further down keeps their place when a song joins the list (#208, motion: ${reducedMotion})`, async ({
    page,
  }) => {
    const songs = Array.from({ length: 25 }, (_, i) => song(`Song ${i}`, Date.now() - (i + 1) * 60_000));
    await serveSongs(page, G_A, songs, never);
    await page.emulateMedia({ reducedMotion });
    await page.setViewportSize({ width: 390, height: 844 });
    await publish("Song 0");
    await openHistory(page);
    await expect(rows(page)).toHaveCount(24);
    await page.waitForTimeout(2500);
    await page.evaluate(() => window.scrollTo(0, 500));
    // In every frame, not only at the end.
    const places = rows(page)
      .nth(12)
      .evaluate(
        (el) =>
          new Promise<number[]>((done) => {
            const seen: number[] = [];
            const look = () => {
              seen.push(Math.round(el.getBoundingClientRect().y));
              if (seen.length < 90) requestAnimationFrame(look);
              else done([...new Set(seen)]);
            };
            look();
          }),
      );
    songs.unshift(song("Yoru", Date.now()));
    await publish("Yoru");
    await expect(rows(page)).toHaveCount(25);
    expect(await places).toHaveLength(1);
  });

test("the real list: no hidden song and no hidden name, and the plus adds to this server's Queue (#197)", async ({
  page,
}) => {
  const id = `${G_A}-history`;
  const now = Date.now();
  await db.from("song_sharing").upsert({ discord_id: shy.id, shared: false });
  const session = await db.from("listening_sessions").insert({
    id,
    guild_id: G_A,
    guild_name: "Alpha Hall",
    start_time: now - 5000,
    is_active: false,
    end_time: now,
    track_count: 3,
  });
  expect(session.error).toBeNull();
  const saved = await db.from("listening_session_tracks").insert(
    [
      { title: "Shared", by: { id: fah.id, name: "Fah" }, visible: true },
      { title: "Secret room", by: { id: fah.id, name: "Fah" }, visible: false },
      { title: "Nameless", by: shy, visible: true },
    ].map(({ title, by, visible }, seq) => ({
      session_id: id,
      seq,
      guild_id: G_A,
      title,
      author: "Narze Test",
      uri: uriOf(title),
      thumbnail: null,
      duration_ms: 1000,
      played_at: now - 3000 + seq,
      requester_id: by.id,
      requester_name: by.name,
      requester_avatar_url: null,
      channel_visible: visible,
    })),
  );
  expect(saved.error).toBeNull();

  await openHistory(page);
  await expect.poll(() => titles(page)).toEqual(["Nameless", "Shared"]);
  await expect(rows(page).last()).toContainText("ขอโดย Fah");
  await expect(rows(page).first()).not.toContainText("ขอโดย");
  await expect(page.getByTestId("page")).not.toContainText("Shy Person");

  await page.getByRole("button", { name: "เพิ่ม Shared ต่อคิว" }).click();
  await expect(page.getByText("เพิ่มแล้ว อยู่ลำดับที่ 1")).toBeVisible();
  expect(received.map((c) => [c.guildId, c.command])).toEqual([
    [G_A, expect.objectContaining({ action: "play", query: uriOf("Shared") })],
  ]);
});

test("changing the server while its songs load never mixes the two (#197)", async ({ page }) => {
  let release: () => void = () => {};
  const held = new Promise<void>((r) => {
    release = r;
  });
  let waiting = 0;
  await page.route(
    (address) => address.pathname === `/api/guilds/${G_A}/songs`,
    async (route) => {
      waiting += 1;
      await held;
      await route.fulfill({ json: { songs: [song("Of Alpha", Date.now())], next: null } }).catch(() => {});
    },
  );
  await serveSongs(page, G_B, [song("Of Beta", Date.now())], never);
  // The top bar's switcher, which stays on the page.
  await page.setViewportSize({ width: 390, height: 844 });
  await openHistory(page);
  await expect.poll(() => waiting).toBeGreaterThan(0);
  await page.getByTestId("current-guild").click();
  await page
    .getByRole("dialog", { name: "เปลี่ยนเซิร์ฟเวอร์" })
    .getByRole("button", { name: /Beta Hall/ })
    .click();
  await expect.poll(() => titles(page)).toEqual(["Of Beta"]);
  release();
  await page.waitForTimeout(500);
  expect(await titles(page)).toEqual(["Of Beta"]);
  await expect(page).toHaveURL("/sessions");
});

test("with no server chosen, History says so and lets one be chosen (#197)", async ({ page }) => {
  await serveSongs(page, G_B, [song("Of Beta", Date.now())], never);
  await page.goto("/sessions");
  await expect(page.getByText(/^ยังไม่ได้เลือกเซิร์ฟเวอร์/)).toBeVisible();
  await page.getByRole("main").getByRole("button", { name: "เลือกเซิร์ฟเวอร์" }).click();
  await page
    .getByRole("dialog", { name: "เปลี่ยนเซิร์ฟเวอร์" })
    .getByRole("button", { name: /Beta Hall/ })
    .click();
  await expect.poll(() => titles(page)).toEqual(["Of Beta"]);
  await expect(currentGuild(page)).toContainText("Beta Hall");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // The button that had focus is gone; focus is not.
  await expect(page.getByRole("main")).toBeFocused();
});

test("where scrolling loads nothing, the button does, by keyboard and after a failure (#197)", async ({ page }) => {
  await page.addInitScript(() => {
    window.IntersectionObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return [];
      }
    } as unknown as typeof IntersectionObserver;
  });
  let failing = true;
  const songs = Array.from({ length: 25 }, (_, i) => song(`S${i}`, Date.now() - i * 1000));
  await serveSongs(page, G_A, songs, (before) => failing && before !== null);
  await openHistory(page);
  await expect(rows(page)).toHaveCount(20);
  await page.getByRole("button", { name: "ดูเพลงเก่ากว่านี้" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("page").getByRole("alert")).toHaveText("โหลดเพลงเก่าไม่ได้");
  // The songs already there stay, and it is the same button.
  await expect(rows(page)).toHaveCount(20);
  await expect(page.getByRole("button", { name: "ลองอีกครั้ง" })).toBeFocused();
  failing = false;
  await page.keyboard.press("Enter");
  await expect(rows(page)).toHaveCount(25);
  expect(await titles(page)).toEqual(songs.map((s) => s.title));
  await expect(page.getByRole("main")).toBeFocused();
});
