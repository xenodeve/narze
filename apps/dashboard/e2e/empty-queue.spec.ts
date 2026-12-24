import AxeBuilder from "@axe-core/playwright";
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
  type Requester,
  type VoiceMostPlayed,
} from "@narze/shared";
import { expect, type Page, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import Redis from "ioredis";
import { currentGuild, signInThroughPopup } from "./support";

const G = "954000000000000001";
const LOUNGE = "954000000000000101";
const mai = { id: "499900000000000001", username: "mai195", globalName: "Mai" };
const asMai: Requester = { id: mai.id, name: "Mai", avatarUrl: null };
const asTon: Requester = { id: "499900000000000002", name: "Ton", avatarUrl: null };
/** Keeps their name to themselves. */
const asKim: Requester = { id: "499900000000000003", name: "Kim", avatarUrl: null };

const url = process.env.REDIS_URL ?? DEFAULT_REDIS_URL;
const redis = new Redis(url);
const bot = new Redis(url);
const supabase = localSupabase();
const db = createClient(supabase.url, supabase.secretKey, { auth: { persistSession: false } });
const received: PlayerCommand[] = [];
/** Why the Bot refuses the next songs; null: it plays them. */
let refusal: string | null = null;
/** New per run: the Backend drops an older revision of an epoch it has seen. */
const EPOCH = `empty-e2e-${Date.now()}`;
let revision = 3000;
let sessions = 0;
const model = { current: null as string | null, queue: [] as string[] };

const uriOf = (title: string) => `https://music.youtube.com/watch?v=empty-${title}`;
const track = (title: string) => ({
  uri: uriOf(title),
  source: "youtubemusic" as const,
  title,
  author: "Narze Test",
  durationMs: 200_000,
  artworkUrl: null,
  requester: asMai,
});

/** The Bot's side of the contract: the keys, then the event. */
async function publish(current: string | null, queue: string[] = []): Promise<void> {
  model.current = current;
  model.queue = queue;
  revision += 1;
  const state: PlayerState = {
    guildId: G,
    current: current === null ? null : track(current),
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
    voiceChannelId: LOUNGE,
  };
  await redis.set(RedisKeys.playerState(G), JSON.stringify(state));
  await redis.set(
    RedisKeys.playerSummary(G),
    JSON.stringify({ playing: current !== null, queueLength: queue.length, voiceChannelId: LOUNGE }),
  );
  await tell(GuildEventTypes.playerState, state, revision);
}

const tell = (type: string, data: unknown, at = 0) =>
  redis.publish(
    Channels.guildEvents,
    JSON.stringify({ type, guildId: G, revision: at, sequence: at, ts: Date.now(), data }),
  );

/** No Player at all. */
async function gone(): Promise<void> {
  model.current = null;
  model.queue = [];
  await redis.del(RedisKeys.playerState(G), RedisKeys.playerSummary(G));
  await tell(GuildEventTypes.playerGone, null);
}

/** Who is in the voice channel, as the Bot says it. */
async function inVoice(members: Requester[]): Promise<void> {
  const list = [{ id: LOUNGE, name: "Lounge", members, visibleToEveryMember: true }];
  await redis.set(RedisKeys.voiceChannels(G), JSON.stringify(list));
  await tell(GuildEventTypes.voiceUpdate, list);
}

/** A Listening Session with these songs, oldest first, as the Bot saves it (#194). */
async function played(...songs: Array<[title: string, by: Requester, visible?: boolean]>): Promise<void> {
  const id = `${G}-${Date.now()}-${++sessions}`;
  const now = Date.now();
  const { error } = await db.from("listening_sessions").insert({
    id,
    guild_id: G,
    guild_name: "Quiet Room",
    start_time: now,
    is_active: false,
    end_time: now,
    track_count: songs.length,
  });
  if (error) throw new Error(error.message);
  const { error: tracksError } = await db.from("listening_session_tracks").insert(
    songs.map(([title, by, visible = true], seq) => ({
      session_id: id,
      seq,
      guild_id: G,
      title,
      author: "Narze Test",
      uri: uriOf(title),
      thumbnail: null,
      duration_ms: 200_000,
      // All of it just now: only songs from after the feature's own migration are shown.
      played_at: now - songs.length + seq,
      requester_id: by.id,
      requester_name: by.name,
      requester_avatar_url: null,
      channel_visible: visible,
    })),
  );
  if (tracksError) throw new Error(tracksError.message);
}

const forget = async () => {
  await db.from("listening_sessions").delete().eq("guild_id", G);
  await db.from("song_sharing").delete().in("discord_id", [mai.id, asKim.id]);
  await redis.del(RedisKeys.voiceStates(G), RedisKeys.voiceChannels(G));
};

test.beforeAll(async () => {
  await redis.sadd(RedisKeys.botGuilds, G);
  await bot.subscribe(Channels.botCommands);
  bot.on("message", async (_channel, raw) => {
    const command = PlayerCommandSchema.parse(JSON.parse(raw));
    // bot:commands is shared by every spec's pages: count only this spec's server.
    if (command.guildId !== G) return;
    received.push(command);
    const c = command.command;
    const place = model.current === null ? undefined : model.queue.length + 1;
    if (!refusal && c.action === "play") {
      const title = c.query.replace(uriOf(""), "");
      await (model.current === null ? publish(title) : publish(model.current, [...model.queue, title]));
    }
    await redis.publish(
      Channels.botCommandResults,
      JSON.stringify({ id: command.id, ...(refusal ? { ok: false, error: refusal } : { ok: true, place }) }),
    );
  });
});

test.beforeEach(async () => {
  received.length = 0;
  refusal = null;
  await forget();
  await gone();
});

test.afterAll(async () => {
  await forget();
  await gone();
  await redis.srem(RedisKeys.botGuilds, G);
  await bot.quit();
  await redis.quit();
});

async function enter(page: Page, isOwner = true): Promise<void> {
  await setFakeDiscordUser(mai, [{ id: G, name: "Quiet Room", icon: null, owner: isOwner }]);
  await signInThroughPopup(page, "Mai");
  await page.goto(`/guilds/${G}`);
}

const column = (page: Page) => page.getByTestId("queue-column");
const heading = (page: Page) => page.locator("#queue-title");
const people = (page: Page) => page.getByRole("region", { name: "คนในห้องเสียงชอบเปิด" }).getByTestId("song-pick");
const recent = (page: Page) => page.getByRole("region", { name: "ล่าสุดในห้องนี้" }).getByTestId("song-pick");

const songsPath = (at: URL) => at.pathname === `/api/guilds/${G}/songs`;
const mostPath = (at: URL) => at.pathname === `/api/guilds/${G}/voice-most-played`;
const song = (title: string, over: Partial<GuildSong> = {}): GuildSong => ({
  id: `id-${title}`,
  title,
  author: "Narze Test",
  uri: uriOf(title),
  thumbnail: null,
  durationMs: 200_000,
  playedAt: Date.now(),
  requester: asTon,
  ...over,
});
const most = (title: string, person = asTon): VoiceMostPlayed => ({
  person,
  title,
  author: "Narze Test",
  uri: uriOf(title),
  thumbnail: null,
  durationMs: 200_000,
  playCount: 3,
});
/** Answers in place of the Backend. */
async function answers(page: Page, songs: GuildSong[], favourites: VoiceMostPlayed[]): Promise<void> {
  await page.route(songsPath, (route) => route.fulfill({ json: { songs, next: null } }));
  await page.route(mostPath, (route) => route.fulfill({ json: favourites }));
}

test("an empty Queue invites with the songs of the people here and the recent ones, a press away (#195, #196)", async ({
  page,
}) => {
  await db.from("song_sharing").upsert({ discord_id: asKim.id, shared: false });
  await redis.hset(RedisKeys.voiceStates(G), mai.id, LOUNGE);
  await inVoice([asTon, asMai, asKim]);
  await played(
    ["Idol", asTon],
    ["Yoru", asMai],
    ["Yoru", asMai],
    ["Lemon", asTon],
    ["Secret", asTon, false],
    ["Lemon", asMai],
    ["Gurenge", asKim],
    ["Idol", asTon],
  );
  await enter(page);
  await expect(heading(page)).toHaveText("เปิดเพลงแรกกัน");
  await expect(page.getByTestId("empty-queue")).toContainText("ค้นหาเพลงที่อยากฟัง หรือหยิบเพลงที่เพื่อนในห้องฟังกัน");
  // In the channel's order, and nobody who keeps it to themselves.
  await expect(people(page)).toHaveText([/^Idol.*Ton เปิดบ่อยสุด$/, /^Yoru.*Mai เปิดบ่อยสุด$/]);
  // Newest first, each once, and none that is above already.
  await expect(recent(page)).toHaveText([/^Gurenge.*เล่น เมื่อกี้$/, /^Lemon.*Mai เลือก เมื่อกี้$/]);
  for (const never of ["คิวว่าง", "ถัดไป", "Secret", "Kim"]) await expect(column(page)).not.toContainText(never);

  // Nothing plays: it starts at once, and is no longer something to pick.
  await column(page).getByRole("button", { name: "เล่น Lemon", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("now-title")).toHaveText("Lemon");
  expect(received.map((c) => c.command)).toMatchObject([{ action: "play", query: uriOf("Lemon"), next: false }]);
  await expect(heading(page)).toHaveText("เพลงต่อไปเอาอะไรดี");
  await expect(heading(page)).toBeFocused();
  await expect(page.getByTestId("empty-queue")).toContainText("ถ้าไม่มีเพลงต่อ บอทจะออกจากห้องเสียง");
  await expect(recent(page)).toHaveText([/^Gurenge/]);

  // Something plays: it goes after it, and the Queue is a list again.
  await page.getByRole("button", { name: "เพิ่ม Gurenge ต่อคิว" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("queue-row")).toHaveCount(1);
  await expect(page.getByTestId("queue-row")).toContainText("Gurenge");
  await expect(heading(page)).toHaveText("ถัดไป 1 เพลง");
  await expect(heading(page)).toBeFocused();
  await expect(page.getByText("เพิ่มแล้ว อยู่ลำดับที่ 1")).toBeVisible();
  await expect(page.getByTestId("song-pick")).toHaveCount(0);
});

test("it follows the people in voice and the songs without a reload, and never offers the song that plays (#195, #196)", async ({
  page,
}) => {
  await inVoice([asTon, asMai]);
  await publish(null);
  await played(["Yoru", asMai], ["Idol", asTon]);
  await enter(page);
  await expect(people(page)).toHaveText([/^Idol/, /^Yoru/]);

  // Repeated until the tab is in the server's room to hear it.
  await expect(async () => {
    await inVoice([asMai]);
    await expect(people(page)).toHaveText([/^Yoru/], { timeout: 500 });
  }).toPass();
  await expect(recent(page)).toHaveText([/^Idol/]);
  await inVoice([]);
  await expect(page.getByRole("region", { name: "คนในห้องเสียงชอบเปิด" })).toHaveCount(0);
  await expect(recent(page)).toHaveText([/^Idol/, /^Yoru/]);

  // Shown before it is saved, saved while it plays, and offered once it is over.
  await publish("Pretender");
  await expect(heading(page)).toHaveText("เพลงต่อไปเอาอะไรดี");
  await played(["Pretender", asTon]);
  await inVoice([]);
  await expect(recent(page)).toHaveText([/^Idol/, /^Yoru/]);
  await publish("Idol");
  await expect(recent(page)).toHaveText([/^Pretender/, /^Yoru/]);
  await publish(null);
  await expect(recent(page)).toHaveText([/^Pretender/, /^Idol/, /^Yoru/]);
});

test("my name leaves the Queue once I turn sharing off (#195)", async ({ page }) => {
  await inVoice([asMai]);
  await publish(null);
  await played(["Yoru", asMai]);
  await enter(page);
  // Left before the server list came, it would not be the current server.
  await expect(currentGuild(page)).toContainText("Quiet Room");
  await expect(people(page)).toHaveText([/Mai เปิดบ่อยสุด$/]);
  const menu = page.getByRole("navigation", { name: "เมนูหลัก" });
  await menu.getByRole("link", { name: "ตั้งค่า", exact: true }).click();
  const sharing = page.getByRole("switch", { name: "ให้คนในห้องเห็นเพลงที่ฉันเปิดบ่อย" });
  await sharing.press("Space");
  await expect(sharing).not.toBeChecked();
  await menu.getByRole("link", { name: "ที่ถูกใจ" }).click();
  await expect(people(page)).toHaveCount(0);
  await expect(recent(page)).toHaveText([/^Yoru.*เล่น เมื่อกี้$/]);
  await expect(column(page)).not.toContainText("Mai");
});

test("nothing is asked for while the Queue has a song or cannot be seen (#195)", async ({ page }) => {
  let asked = 0;
  page.on("request", (request) => {
    const at = new URL(request.url());
    if (request.method() === "GET" && (songsPath(at) || mostPath(at))) asked += 1;
  });
  await answers(page, [song("Lemon")], [most("Idol")]);
  await publish("Yoru", ["Gurenge"]);
  await enter(page);
  await expect(page.getByTestId("queue-row")).toHaveCount(1);
  await page.waitForTimeout(500);
  expect(asked).toBe(0);

  const box = column(page).getByRole("searchbox");
  let n = 0;
  for (const [hide, show] of [
    [() => box.fill("https://"), () => box.fill("")],
    [
      () => page.getByRole("button", { name: "ซ่อนคิว" }).click(),
      () => page.getByRole("button", { name: "เปิดคิว" }).click(),
    ],
  ] as const) {
    await hide();
    // What was asked for before it was hidden is over.
    await page.waitForTimeout(500);
    const before = asked;
    const title = `Hidden ${++n}`;
    await publish(title);
    await expect(page.getByTestId("now-title")).toHaveText(title);
    await expect(heading(page)).toHaveText("เพลงต่อไปเอาอะไรดี");
    await page.waitForTimeout(500);
    expect(asked).toBe(before);
    await show();
    await expect(people(page)).toHaveText([/^Idol/]);
    await expect.poll(() => asked).toBe(before + 2);
  }
});

test("one list that fails leaves the other, both say it once, and each can be tried again (#195, #196)", async ({
  page,
}) => {
  await answers(page, [song("Lemon")], [most("Idol")]);
  await page.route(songsPath, (route) => route.abort());
  await enter(page);
  const alert = column(page).getByRole("alert");
  const retry = column(page).getByRole("button", { name: "ลองอีกครั้ง" });
  await expect(people(page)).toHaveText([/^Idol/]);
  await expect(alert).toContainText("โหลดเพลงล่าสุดไม่ได้");
  await page.unroute(songsPath);
  await page.route(songsPath, (route) => route.fulfill({ json: { songs: [song("Lemon")], next: null } }));
  await retry.focus();
  await page.keyboard.press("Enter");
  await expect(recent(page)).toHaveText([/^Lemon/]);
  await expect(people(page)).toHaveText([/^Idol/]);
  await expect(alert).toHaveCount(0);
  await expect(heading(page)).toBeFocused();

  await page.route(mostPath, (route) => route.fulfill({ status: 503 }));
  await page.reload();
  await expect(recent(page)).toHaveText([/^Lemon/]);
  await expect(alert).toContainText("โหลดเพลงของคนในห้องเสียงไม่ได้");

  await page.route(songsPath, (route) => route.fulfill({ status: 503 }));
  await page.reload();
  await expect(alert).toHaveCount(1);
  await expect(alert).toContainText("โหลดเพลงแนะนำไม่ได้");
  await expect(heading(page)).toHaveText("เปิดเพลงแรกกัน");
  await page.route(songsPath, (route) => route.fulfill({ json: { songs: [], next: null } }));
  await page.route(mostPath, (route) => route.fulfill({ json: [] }));
  await retry.click();
  // With nothing to show the invitation stands alone, and does not speak of songs that are not there.
  await expect(alert).toHaveCount(0);
  await expect(page.getByTestId("empty-queue")).toHaveText("ค้นหาเพลงที่อยากฟัง");
});

test("a refused song says why and can be pressed again (#195)", async ({ page }) => {
  await answers(page, [song("Lemon", { requester: null, playedAt: Date.now() - 26 * 3_600_000 })], [most("Idol")]);
  await enter(page);
  refusal = "voice-channel-required";
  const lemon = column(page).getByRole("button", { name: "เล่น Lemon", exact: true });
  await lemon.focus();
  await page.keyboard.press("Enter");
  // An owner is asked where the Bot should go; they would rather not say.
  await expect(page.getByRole("dialog", { name: "เลือกห้องเสียง" })).toBeVisible();
  await page.keyboard.press("Escape");
  const why = page.getByText("เพิ่มไม่ได้: เข้าห้องเสียงก่อน หรือเลือกห้องให้บอทที่หน้าเพลง");
  await expect(why).toBeVisible();
  await expect(lemon).toBeFocused();
  await expect(recent(page)).toHaveText([/^Lemon.*เล่น 1 วันก่อน$/]);
  refusal = null;
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("now-title")).toHaveText("Lemon");
  await expect(why).toHaveCount(0);
});

test("without Control Permission the songs can be seen, with what to do first and nothing to press (#195)", async ({
  page,
}) => {
  await answers(page, [song("Lemon")], [most("Idol")]);
  await enter(page, false);
  await expect(heading(page)).toHaveText("ยังไม่มีเพลงต่อไป");
  await expect(page.getByTestId("empty-queue")).toContainText("เข้าห้องเสียงแล้วมาเลือกเพลงกัน");
  await expect(people(page)).toHaveText([/^Idol.*3:20$/]);
  await expect(page.getByTestId("song-pick").getByRole("button")).toHaveCount(0);
  await publish("Yoru");
  await page.reload();
  await expect(page.getByTestId("empty-queue")).toContainText("เข้าห้องเสียงเดียวกับบอทแล้วมาเลือกเพลงกัน");
});

test("it fits the narrow column, and a phone in the Queue sheet (#195, #196)", async ({ page }) => {
  test.setTimeout(90_000);
  const long = "ชื่อที่ยาวมากจนไม่น่าจะพอดีกับแถวเดียวบนจอเล็ก ".repeat(3);
  const someone = { ...asTon, name: long };
  await answers(
    page,
    [song(`Recent ${long}`, { requester: someone, playedAt: Date.now() - 23.5 * 3_600_000 })],
    [most(`Loved ${long}`, someone), most(`Loved ${long}`, asMai)],
  );
  await enter(page);
  const picks = page.getByTestId("song-pick");
  const fits = async (at: string) => {
    // Two people with the same song share a row.
    await expect(picks, at).toHaveCount(2);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
      at,
    ).toBe(0);
    for (const pick of await picks.all()) {
      const row = await pick.boundingBox();
      const button = await pick.getByRole("button").boundingBox();
      if (!row || !button) throw new Error(`${at}: no layout`);
      expect(Math.min(button.width, button.height), at).toBeGreaterThanOrEqual(44);
      // Its ring reaches into the gutter, as the design has it.
      expect(button.x + button.width, at).toBeLessThanOrEqual(row.x + row.width + 4);
    }
    // The time is whole beside a name that is not.
    const time = await page.getByText("เลือก 23 ชม.ก่อน").boundingBox();
    const button = await picks.last().getByRole("button").boundingBox();
    expect((time?.x ?? 0) + (time?.width ?? 0), at).toBeLessThanOrEqual(button?.x ?? 0);
  };
  const axe = async (at: string) => {
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      // Past the colours' change, which axe would measure halfway.
      await page.waitForTimeout(300);
      const { violations } = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .exclude("canvas")
        .analyze();
      expect(
        violations.map((v) => v.id),
        `${at} ${colorScheme}`,
      ).toEqual([]);
    }
  };
  for (const width of [901, 1024, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await picks.last().scrollIntoViewIfNeeded();
    await fits(`${width}`);
  }
  await axe("column");

  await publish("Yoru");
  await page.setViewportSize({ width: 320, height: 568 });
  const sheet = page.getByTestId("phone-queue");
  await expect(sheet).toContainText("เพลงต่อไปเอาอะไรดี");
  await page.getByRole("button", { name: /^เปิดคิว/ }).click();
  await expect(sheet.getByRole("heading", { name: "เพลงต่อไปเอาอะไรดี" })).toBeVisible();
  // Past the slide, which axe would measure halfway.
  await page.waitForTimeout(600);
  await fits("sheet");
  await page.setViewportSize({ width: 390, height: 844 });
  await fits("sheet, 390");
  await page.setViewportSize({ width: 320, height: 568 });
  await axe("sheet");
  await sheet.getByRole("button", { name: /^เพิ่ม Recent/ }).click();
  await expect(sheet.getByTestId("queue-row")).toHaveCount(1);
  await expect(sheet).toHaveAttribute("data-up", "true");
});

test("how long ago a song played moves on by itself while nothing else happens (#195)", async ({ page }) => {
  // The panel's minute, made short.
  await page.addInitScript(() => {
    const real = window.setInterval;
    window.setInterval = ((run: TimerHandler, ms?: number, ...rest: unknown[]) =>
      real(run, ms === 60_000 ? 100 : ms, ...rest)) as typeof window.setInterval;
  });
  await answers(page, [song("Lemon")], []);
  await enter(page);
  await expect(recent(page)).toHaveText([/^Lemon.*Ton เลือก เมื่อกี้$/]);
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => {
    const now = Date.now;
    Date.now = () => now() + 5 * 60_000;
  });
  await expect(recent(page)).toHaveText([/^Lemon.*Ton เลือก 5 นาทีก่อน$/]);
});
