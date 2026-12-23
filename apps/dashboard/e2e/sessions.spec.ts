import { setFakeDiscordUser } from "@narze/fake-discord";
import { localSupabase } from "@narze/fake-discord/supabase-local";
import {
  Channels,
  DEFAULT_REDIS_URL,
  GuildEventTypes,
  type ListeningSession,
  PlayerCommandSchema,
  RedisKeys,
  sessionEvent,
  sessionSummary,
  trackKey,
} from "@narze/shared";
import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import Redis from "ioredis";
import { currentGuild, guildIconUrl, signInThroughPopup, stubDiscordCdn } from "./support";

const G = "940000000000000001";
const nok = { id: "490000000000000208", username: "nok108", globalName: "Nok" };
const url = process.env.REDIS_URL ?? DEFAULT_REDIS_URL;
const redis = new Redis(url);
const bot = new Redis(url);
const received: unknown[] = [];
const supabase = localSupabase();
const admin = createClient(supabase.url, supabase.secretKey, { auth: { persistSession: false } });
const nokAsRequester = { id: nok.id, name: "Nok", avatarUrl: null };
const SESSION_ID = `${G}-1700000000000`;

const session = (over: Partial<ListeningSession> = {}): ListeningSession => ({
  id: SESSION_ID,
  guildId: G,
  guildName: "Session Club",
  channelId: "940000000000000093",
  startTime: Date.now() - 15 * 60_000,
  endTime: null,
  isActive: true,
  tracks: [
    {
      title: "Idol",
      author: "YOASOBI",
      uri: "https://www.youtube.com/watch?v=idol",
      thumbnail: null,
      durationMs: 213_000,
      playedAt: Date.now() - 15 * 60_000,
      requester: nokAsRequester,
    },
  ],
  participants: [{ ...nokAsRequester, joinedAt: Date.now() - 15 * 60_000 }],
  ...over,
});

test.beforeAll(async () => {
  await redis.sadd(RedisKeys.botGuilds, G);
  await redis.hset(RedisKeys.voiceStates(G), nok.id, "93");
  await admin.from("listening_sessions").delete().eq("guild_id", G);
  await admin.from("play_history").delete().eq("guild_id", G);
  await admin.from("play_history").delete().eq("discord_id", nok.id);
  await bot.subscribe(Channels.botCommands);
  bot.on("message", (_c, raw) => {
    const command = PlayerCommandSchema.parse(JSON.parse(raw));
    // bot:commands is shared by every spec's pages: count only this spec's server.
    if (command.guildId !== G) return;
    received.push(command);
    void redis.publish(Channels.botCommandResults, JSON.stringify({ id: command.id, ok: true }));
  });
});

test.afterAll(async () => {
  await admin.from("listening_sessions").delete().eq("guild_id", G);
  await admin.from("play_history").delete().eq("guild_id", G);
  await admin.from("play_history").delete().eq("discord_id", nok.id);
  await redis.srem(RedisKeys.botGuilds, G);
  await redis.del(RedisKeys.voiceStates(G));
  await bot.quit();
  await redis.quit();
});

const publish = (type: string, data: ListeningSession) =>
  redis.publish(
    Channels.guildEvents,
    JSON.stringify({ type, guildId: G, revision: 0, sequence: 0, ts: Date.now(), data: sessionEvent(data) }),
  );

test("a session shows up live, and its detail replays a track into a server (#108, AC5)", async ({ page }) => {
  await stubDiscordCdn(page);
  await setFakeDiscordUser(nok, [{ id: G, name: "Session Club", icon: "5e55", owner: false }]);
  await signInThroughPopup(page, "Nok");
  let guildFetches = 0;
  page.on("request", (r) => r.url().includes("/api/me/guilds") && r.method() === "GET" && guildFetches++);
  await page.goto("/sessions");
  await expect(page.getByRole("heading", { name: "ประวัติ", level: 1 })).toBeVisible();
  // My sessions are the other side of the switch, which is in the URL (#197).
  await page.getByRole("tab", { name: "ที่ฉันฟัง" }).click();
  await expect(page).toHaveURL("/sessions?view=mine");
  await page.reload();
  await expect(page.getByRole("tab", { name: "ที่ฉันฟัง" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText(/^ยังไม่มีเซสชัน/)).toBeVisible();
  await expect(page.getByTestId("session-card")).toHaveCount(0);

  // Settled: the sidebar has its list. A row that appears later reads it, and fetches nothing (#170).
  await expect(
    page.getByRole("navigation", { name: "เซิร์ฟเวอร์ของคุณ" }).getByRole("button", { name: /Session Club/ }),
  ).toBeVisible();
  await page.waitForTimeout(1500);
  const settled = guildFetches;

  // The Bot saves a new session at once, then announces it to its participants.
  await admin.from("listening_sessions").insert({
    id: SESSION_ID,
    guild_id: G,
    guild_name: "Session Club",
    channel_id: "940000000000000093",
    start_time: session().startTime,
    is_active: true,
    participants: session().participants,
    participant_ids: [nok.id],
    track_count: 1,
  });
  await admin.from("listening_session_tracks").insert(
    session().tracks.map((t, seq) => ({
      session_id: SESSION_ID,
      seq,
      guild_id: G,
      title: t.title,
      author: t.author,
      uri: t.uri,
      thumbnail: t.thumbnail,
      duration_ms: t.durationMs,
      played_at: t.playedAt,
      requester_id: t.requester.id,
      requester_name: t.requester.name,
      requester_avatar_url: t.requester.avatarUrl,
    })),
  );
  await publish(GuildEventTypes.sessionUpdate, session());
  const card = page.getByTestId("session-card");
  await expect(card).toHaveCount(1, { timeout: 2000 });
  await expect(card).toContainText("Session Club");
  // The server's own picture beside its name (#170).
  const sessionIcon = guildIconUrl(G, "5e55");
  await expect(card.getByTestId("guild-icon")).toHaveAttribute("src", sessionIcon);
  await page.waitForTimeout(500);
  expect(guildFetches).toBe(settled);
  await expect(card.getByText("Live")).toBeVisible();
  await expect(card).toContainText("1 เพลง");

  // The search runs on the server: by server name, people and track.
  await page.getByRole("searchbox", { name: "ค้นหาเซสชัน" }).fill("nothing like it");
  await expect(card).toHaveCount(0);
  await page.getByRole("searchbox", { name: "ค้นหาเซสชัน" }).fill("idol");
  await expect(card).toHaveCount(1);

  await card.getByRole("link").click();
  await expect(page.getByRole("heading", { name: "Session Club", level: 1 })).toBeVisible();
  await expect(page.locator("header").getByTestId("guild-icon")).toHaveAttribute("src", sessionIcon);
  await expect(page.getByTestId("session-track")).toHaveText([/Idol.*Nok/]);
  await page.getByRole("button", { name: "เล่น Idol" }).click();
  await page
    .getByRole("dialog", { name: "เลือกเซิร์ฟเวอร์" })
    .getByRole("button", { name: /Session Club/ })
    .click();
  await expect.poll(() => received.length).toBeGreaterThan(0);
  expect(received.at(-1)).toMatchObject({
    guildId: G,
    command: { action: "play", query: "https://www.youtube.com/watch?v=idol" },
  });
  // Asked once: the next song from History goes to the same server by itself (#186).
  await expect(page.getByText("เพิ่ม Idol ใน Session Club แล้ว")).toBeVisible();
  const before = received.length;
  await page.getByRole("button", { name: "เล่น Idol" }).click();
  await expect.poll(() => received.length).toBe(before + 1);
  expect(received.at(-1)).toMatchObject({ guildId: G, command: { action: "play" } });
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // The Bot leaves voice: the session ends live on the open list, which Back leads to (#197).
  await page.goBack();
  await expect(page).toHaveURL("/sessions?view=mine");
  await expect(page.getByTestId("session-card").getByText("Live")).toHaveCount(1);
  // As the Bot does: the row first, then the announcement (a tab that reloads reads the row).
  const ended = Date.now();
  await admin.from("listening_sessions").update({ is_active: false, end_time: ended }).eq("id", SESSION_ID);
  await publish(GuildEventTypes.sessionEnd, session({ isActive: false, endTime: ended }));
  await expect(page.getByTestId("session-card").getByText("Live")).toHaveCount(0, { timeout: 2000 });
});

test("before typing, Search offers my top-played and the current server's; a click plays it (#108, AC4, #185)", async ({
  page,
}) => {
  const play = (title: string) => ({
    trackId: trackKey(title, "YOASOBI"),
    title,
    artist: "YOASOBI",
    uri: `https://www.youtube.com/watch?v=${title.toLowerCase()}`,
    thumbnail: null,
    durationMs: 200_000,
    source: "youtube",
    isMusic: true,
    isVideo: false,
  });
  // The last one was played in a hidden voice channel: mine to see, not the server's (#195).
  const plays = ["Yoru", "Yoru", "Gunjou", "Secret"];
  for (const title of plays) {
    await admin.rpc("record_play", { p_guild: G, p_user: nok.id, p_track: play(title) });
  }
  const heard = { ...session(), id: `${SESSION_ID}-top` };
  await admin.from("listening_sessions").insert({
    id: heard.id,
    guild_id: G,
    guild_name: heard.guildName,
    start_time: heard.startTime,
    is_active: false,
    end_time: Date.now(),
    track_count: plays.length,
  });
  const { error } = await admin.from("listening_session_tracks").insert(
    plays.map((title, seq) => ({
      session_id: heard.id,
      seq,
      guild_id: G,
      title,
      author: "YOASOBI",
      uri: play(title).uri,
      duration_ms: 200_000,
      played_at: Date.now() - plays.length + seq,
      requester_id: nok.id,
      requester_name: "Nok",
      channel_visible: title !== "Secret",
    })),
  );
  expect(error).toBeNull();
  await setFakeDiscordUser(nok, [{ id: G, name: "Session Club", icon: null, owner: false }]);
  await signInThroughPopup(page, "Nok");
  await page.goto("/search");
  const mine = page.getByRole("region", { name: "เพลงที่คุณเล่นบ่อย" });
  const server = page.getByRole("region", { name: "เพลงฮิตใน Session Club" });
  await expect(mine.getByTestId("top-played")).toHaveText([/Yoru.*2/, /Secret.*1/, /Gunjou.*1/]);
  // No server opened yet, so there is no server's list to show.
  await expect(server).toHaveCount(0);

  // The idle server page leaves both to Search, and still takes a song.
  await page.goto(`/guilds/${G}`);
  await expect(page.getByRole("searchbox", { name: "เพิ่มเพลง ค้นหาหรือวางลิงก์" })).toBeVisible();
  await expect(page.getByTestId("top-played")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "ชาร์ตเพลง" })).toHaveCount(0);
  await expect(currentGuild(page)).toContainText("Session Club");

  await page.goto("/search");
  await expect(server.getByTestId("top-played")).toHaveText([/Yoru.*2/, /Gunjou.*1/]);
  const before = received.length;
  await mine.getByRole("button", { name: "เล่น Yoru" }).click();
  await expect.poll(() => received.length).toBeGreaterThan(before);
  expect(received.at(-1)).toMatchObject({
    guildId: G,
    command: { action: "play", query: "https://www.youtube.com/watch?v=yoru" },
  });

  // A server named with one long word wraps in the heading, inside a narrow phone (#185).
  await page.route("**/api/me/guilds", async (route) => {
    const res = await route.fetch();
    const guilds = (await res.json()) as Array<Record<string, unknown>>;
    await route.fulfill({ response: res, json: guilds.map((g) => ({ ...g, name: "W".repeat(90) })) });
  });
  await page.setViewportSize({ width: 320, height: 700 });
  await page.reload();
  const heading = page.getByRole("heading", { name: /^เพลงฮิตใน W+$/ });
  await expect(heading).toBeVisible();
  const box = await heading.evaluate((el) => ({ content: el.scrollWidth, own: el.clientWidth }));
  expect(box.content).toBeLessThanOrEqual(box.own);
  expect(box.own).toBeLessThanOrEqual(320);
});

test("the sessions I listened to are those of the last search, and a failed refresh keeps them (#197)", async ({
  page,
}) => {
  await setFakeDiscordUser(nok, [{ id: G, name: "Session Club", icon: null, owner: false }]);
  await signInThroughPopup(page, "Nok");
  let connections = 0;
  let drop: () => Promise<void> = async () => {};
  await page.routeWebSocket(/socket\.io/, (ws) => {
    connections += 1;
    ws.connectToServer();
    drop = () => ws.close();
  });
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const asked: Array<string | null> = [];
  let failing = false;
  await page.route(
    (at) => at.pathname === "/api/sessions",
    async (route) => {
      const q = new URL(route.request().url()).searchParams.get("q");
      asked.push(q);
      if (failing) return route.fulfill({ status: 503 });
      if (q === "le") await held;
      await route.fulfill({ json: [sessionSummary(session({ id: `${G}-1`, guildName: `Found ${q}` }))] });
    },
  );
  await page.goto("/sessions?view=mine");
  const card = page.getByTestId("session-card");
  await expect(card).toContainText("Found null");
  const box = page.getByRole("searchbox", { name: "ค้นหาเซสชัน" });
  await box.fill("le");
  await expect.poll(() => asked).toContain("le");
  await box.fill("lemon");
  await expect(card).toContainText("Found lemon");
  release();
  await page.waitForTimeout(500);
  await expect(card).toContainText("Found lemon");

  // The connection drops and comes back, but the list cannot be read again.
  failing = true;
  const [before, seen] = [asked.length, connections];
  await drop();
  await expect.poll(() => connections, { timeout: 15_000 }).toBeGreaterThan(seen);
  await expect.poll(() => asked.length).toBeGreaterThan(before);
  await page.waitForTimeout(500);
  await expect(card).toContainText("Found lemon");
  // Another search that fails says so: these rows are not its answer.
  await box.fill("lemon tree");
  await expect(page.getByText("โหลดประวัติไม่ได้")).toBeVisible();
});
