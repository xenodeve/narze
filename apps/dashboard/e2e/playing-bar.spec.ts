import { setFakeDiscordUser } from "@narze/fake-discord";
import {
  Channels,
  DEFAULT_REDIS_URL,
  GuildEventTypes,
  type PlayerCommand,
  PlayerCommandSchema,
  type PlayerState,
  RedisKeys,
} from "@narze/shared";
import { expect, type Page, test } from "@playwright/test";
import Redis from "ioredis";
import { currentGuild, signInThroughPopup } from "./support";

const G_PLAY = "952000000000000001";
const G_OTHER = "952000000000000002";
const G_IDLE = "952000000000000003";
const VOICE = "95";
const noi = { id: "499700000000000001", username: "noi", globalName: "Noi" };
const url = process.env.REDIS_URL ?? DEFAULT_REDIS_URL;
const redis = new Redis(url);
const bot = new Redis(url);
const received: PlayerCommand[] = [];
/** New per run: the Backend drops an older revision of an epoch it has seen. */
const EPOCH = `bar-e2e-${Date.now()}`;
let ok = true;
/** Per server, one apart: a client that sees a gap fetches again (ADR-0007). */
const revisions = new Map<string, number>();

const track = (title: string) => ({
  uri: `https://music.youtube.com/watch?v=bar-${title}`,
  source: "youtubemusic" as const,
  title,
  author: "Narze Test",
  durationMs: 240_000,
  artworkUrl: null,
  requester: { id: noi.id, name: "Noi", avatarUrl: null },
});

/** The Bot's side of the contract: the key, then the event. */
async function publish(guildId: string, title: string | null, queue: string[] = []): Promise<void> {
  const revision = (revisions.get(guildId) ?? 3000) + 1;
  revisions.set(guildId, revision);
  const state: PlayerState = {
    guildId,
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
  await redis.set(RedisKeys.playerState(guildId), JSON.stringify(state));
  await redis.set(
    RedisKeys.playerSummary(guildId),
    JSON.stringify({ playing: title !== null, queueLength: queue.length, voiceChannelId: VOICE }),
  );
  await redis.publish(
    Channels.guildEvents,
    JSON.stringify({
      type: GuildEventTypes.playerState,
      guildId,
      revision,
      sequence: revision,
      ts: Date.now(),
      data: state,
    }),
  );
}

test.beforeAll(async () => {
  await redis.sadd(RedisKeys.botGuilds, G_PLAY, G_OTHER, G_IDLE);
  await redis.del(RedisKeys.playerState(G_IDLE), RedisKeys.playerSummary(G_IDLE));
  await bot.subscribe(Channels.botCommands);
  bot.on("message", (_channel, raw) => {
    const command = PlayerCommandSchema.parse(JSON.parse(raw));
    // bot:commands is shared by every spec's pages: count only this spec's servers.
    if (![G_PLAY, G_OTHER, G_IDLE].includes(command.guildId)) return;
    received.push(command);
    const answer = ok ? { id: command.id, ok: true, place: 1 } : { id: command.id, ok: false, error: "failed" };
    void redis.publish(Channels.botCommandResults, JSON.stringify(answer));
  });
});

test.afterAll(async () => {
  await redis.srem(RedisKeys.botGuilds, G_PLAY, G_OTHER, G_IDLE);
  for (const id of [G_PLAY, G_OTHER]) await redis.del(RedisKeys.playerState(id), RedisKeys.playerSummary(id));
  await bot.quit();
  await redis.quit();
});

test.beforeEach(async () => {
  received.length = 0;
  ok = true;
  await publish(G_PLAY, "Lemon", ["Idol", "Yoru"]);
  await publish(G_OTHER, "Gurenge");
});

const bar = (page: Page) => page.getByTestId("playing-bar");
const queue = (page: Page) => page.getByTestId("queue-column");
const go = (page: Page, link: string) =>
  page.getByRole("navigation", { name: "เมนูหลัก" }).getByRole("link", { name: link, exact: true }).click();

/** Signs in and makes `guildId` the Current Guild by opening its page. */
async function enter(page: Page, guildId = G_PLAY, isOwner = true): Promise<void> {
  await setFakeDiscordUser(noi, [
    { id: G_PLAY, name: "Bar Hall", icon: null, owner: isOwner },
    { id: G_OTHER, name: "Next Door", icon: null, owner: isOwner },
    { id: G_IDLE, name: "Silent Room", icon: null, owner: isOwner },
  ]);
  await signInThroughPopup(page, "Noi");
  await page.goto(`/guilds/${guildId}`);
  await expect(currentGuild(page)).toBeVisible();
}

test("pause and skip work from Search, Liked and History (#187)", async ({ page }) => {
  await enter(page);
  for (const link of ["ค้นหา", "ที่ถูกใจ", "ประวัติ"]) {
    await go(page, link);
    await expect(bar(page), link).toContainText("Lemon");
    received.length = 0;
    await bar(page).getByRole("button", { name: "พัก", exact: true }).click();
    // At once, before the Bot says so.
    await expect(bar(page).getByRole("button", { name: "เล่นต่อ", exact: true })).toBeVisible();
    await bar(page).getByRole("button", { name: "ข้าม", exact: true }).click();
    await expect
      .poll(() => received.map((c) => [c.guildId, c.command.action]), { message: link })
      .toEqual([
        [G_PLAY, "pause"],
        [G_PLAY, "skip"],
      ]);
    // The server's next state replaces the guess for the next page.
    await publish(G_PLAY, "Lemon", ["Idol", "Yoru"]);
    await expect(bar(page).getByRole("button", { name: "พัก", exact: true })).toBeVisible();
  }
  await bar(page).getByRole("link", { name: /Lemon/ }).click();
  await expect(page).toHaveURL(`/guilds/${G_PLAY}`);
});

test("a change made elsewhere reaches the bar and the Queue; pages change on one fetch (#187)", async ({ page }) => {
  await enter(page);
  await go(page, "ที่ถูกใจ");
  await expect(bar(page)).toContainText("Lemon");
  await expect(queue(page).getByTestId("queue-row")).toHaveCount(2);
  // Past the socket handshake's own refetch.
  await page.waitForTimeout(1000);
  const fetched: string[] = [];
  page.on("request", (request) => {
    if (/\/api\/guilds\/\d+\/player$/.test(request.url())) fetched.push(request.url());
  });
  // The same Queue all along, not a new one per page.
  await queue(page).evaluate((el) => {
    (el as unknown as { __kept: number }).__kept = 1;
  });
  for (const [i, link] of ["ค้นหา", "ประวัติ", "เพลง", "ที่ถูกใจ"].entries()) {
    await go(page, link);
    await publish(G_PLAY, `Song ${i}`, [`Next ${i}`]);
    if (link === "เพลง") {
      // The song page is the song: no bar over it.
      await expect(page.getByTestId("now-title")).toHaveText(`Song ${i}`);
      await expect(bar(page)).toHaveCount(0);
    } else {
      await expect(bar(page), link).toContainText(`Song ${i}`);
    }
    await expect(queue(page).getByTestId("queue-row"), link).toHaveCount(1);
    await expect(queue(page), link).toContainText(`Next ${i}`);
  }
  expect(await queue(page).evaluate((el) => (el as unknown as { __kept?: number }).__kept)).toBe(1);
  // Settings has the bar, and its own content where the Queue would be (#207).
  await go(page, "ตั้งค่า");
  await publish(G_PLAY, "Last");
  await expect(bar(page)).toContainText("Last");
  await expect(queue(page)).toHaveCount(0);
  expect(fetched).toEqual([]);
});

test("a song that starts before the first answer arrives is not lost, nor are the controls (#187)", async ({
  page,
}) => {
  await enter(page);
  let release: () => void = () => {};
  const held = new Promise<void>((r) => {
    release = r;
  });
  let answered = 0;
  await page.route(`**/api/guilds/${G_PLAY}/player`, async (route) => {
    // The old song's answer, delivered after the new song's event.
    const response = await route.fetch();
    answered += 1;
    await held;
    await route.fulfill({ response });
  });
  await page.goto("/library");
  await expect.poll(() => answered).toBeGreaterThan(0);
  // Repeated until the tab is in the Guild's room to hear it.
  await expect(async () => {
    await publish(G_PLAY, "Newer");
    await expect(bar(page)).toContainText("Newer", { timeout: 500 });
  }).toPass();
  release();
  await expect(bar(page).getByTestId("toggle-pause")).toBeVisible();
  await expect(bar(page)).toContainText("Newer");
});

test("no bar while nothing plays, and no Bot message in its place; it comes and goes with the song (#187)", async ({
  page,
}) => {
  await enter(page, G_IDLE);
  await go(page, "ที่ถูกใจ");
  await expect(queue(page).getByRole("heading", { name: "เปิดเพลงแรกกัน" })).toBeVisible();
  await expect(queue(page).getByTestId("queue-row")).toHaveCount(0);
  await expect(bar(page)).toHaveCount(0);
  await expect(page.getByRole("status", { name: "สถานะบอท" })).toHaveCount(0);

  // A phone's switch moves the bar to the other server's song, on the same page.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByTestId("current-guild").click();
  await page
    .getByRole("dialog", { name: "เปลี่ยนเซิร์ฟเวอร์" })
    .getByRole("button", { name: /Next Door/ })
    .click();
  await expect(bar(page)).toContainText("Gurenge");
  await expect(page).toHaveURL("/library");
  await publish(G_OTHER, null);
  await expect(bar(page)).toHaveCount(0);
});

test("without Control Permission the song and the Queue stay, with the reason and no controls (#187)", async ({
  page,
}) => {
  await enter(page, G_PLAY, false);
  await go(page, "ค้นหา");
  await expect(bar(page)).toContainText("Lemon");
  await expect(bar(page).getByTestId("control-reason")).toHaveText("เข้าห้องเสียงก่อนถึงจะควบคุมบอทได้");
  // The heart is the user's own.
  await expect(bar(page).getByRole("button")).toHaveCount(1);
  await expect(bar(page).getByRole("button", { name: "ถูกใจ Lemon" })).toBeVisible();
  await expect(bar(page).getByRole("slider")).toHaveCount(0);
  await expect(queue(page).getByTestId("queue-row")).toHaveCount(2);
  await expect(queue(page).getByRole("button", { name: "ล้างคิว" })).toHaveCount(0);

  // A phone's bar has the room for the song only (#207): the player it opens says why.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(bar(page)).toContainText("Narze Test");
  await expect(bar(page).getByTestId("control-reason")).toHaveCount(0);
  await expect(bar(page).getByRole("button")).toHaveCount(1);
  await bar(page)
    .getByRole("button", { name: /เปิดหน้าเพลง/ })
    .click();
  await expect(page.getByTestId("phone-player").getByTestId("control-reason")).toBeVisible();
});

test("the song page hides and shows the Queue, and keeps the choice; other pages always have it (#189)", async ({
  page,
}) => {
  await enter(page);
  const hide = page.getByRole("button", { name: "ซ่อนคิว" });
  const show = page.getByRole("button", { name: "เปิดคิว" });
  const box = queue(page).getByRole("searchbox");
  await box.fill("lemon");
  const width = async () => (await page.getByRole("main").boundingBox())?.width ?? 0;
  const beside = await width();
  await hide.focus();
  await page.keyboard.press("Enter");
  await expect(queue(page)).toBeHidden();
  await expect(show).toBeFocused();
  // The song takes the room.
  expect(await width()).toBeGreaterThan(beside + 300);
  // What was typed is still there.
  await page.keyboard.press("Enter");
  await expect(box).toHaveValue("lemon");
  await hide.click();

  await page.reload();
  await expect(page.getByTestId("now-title")).toHaveText("Lemon");
  await expect(show).toBeVisible();
  await expect(queue(page)).toBeHidden();
  await go(page, "ค้นหา");
  await expect(queue(page).getByTestId("queue-row")).toHaveCount(2);
  await go(page, "เพลง");
  await expect(show).toBeVisible();
  await expect(queue(page)).toBeHidden();
  // Always there, on the narrowest desktop and without a song too.
  await page.setViewportSize({ width: 901, height: 700 });
  await expect(show).toBeInViewport({ ratio: 1 });
  await show.click();
  await expect(queue(page)).toBeVisible();
  await expect(hide).toBeInViewport({ ratio: 1 });
  await publish(G_PLAY, null);
  await expect(page.getByRole("heading", { name: "ยังไม่มีเพลงเล่น" })).toBeVisible();
  await expect(hide).toBeInViewport({ ratio: 1 });
  await page.reload();
  await expect(queue(page)).toBeVisible();
  await expect(hide).toBeVisible();
});

test("a refused command goes back and says why in the bar (#187)", async ({ page }) => {
  await enter(page);
  await go(page, "ที่ถูกใจ");
  ok = false;
  await bar(page).getByTestId("toggle-pause").click();
  await expect(bar(page).getByRole("alert")).toHaveText("ทำไม่สำเร็จ ลองอีกครั้ง");
  await expect(bar(page).getByRole("button", { name: "พัก", exact: true })).toBeVisible();
});

test("on a phone the bar sits on the menu and covers neither the page's end nor a toast (#187)", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await enter(page);
  // The Queue is in the song's player here (#188), and nowhere else.
  await page.getByRole("button", { name: /^เปิดคิว/ }).click();
  await expect(page.getByTestId("phone-queue").getByTestId("queue-row")).toHaveCount(2);
  await page.getByRole("button", { name: "ย่อคิวลง" }).click();
  await page.getByRole("button", { name: "ย่อเพลงลง" }).click();
  await expect(page).toHaveURL("/");
  await go(page, "ค้นหา");
  await expect(bar(page)).toBeVisible();
  await expect(queue(page)).toHaveCount(0);
  const box = async (locator: ReturnType<Page["locator"]>) => {
    const found = await locator.boundingBox();
    if (!found) throw new Error("not on screen");
    return found;
  };
  const top = (await box(bar(page))).y;
  const menu = await box(page.getByRole("navigation", { name: "เมนูหลัก" }));
  expect(top + (await box(bar(page))).height).toBeLessThanOrEqual(menu.y + 1);

  await page.getByRole("searchbox", { name: "ค้นหาเพลง ศิลปิน หรืออัลบั้ม" }).fill("lemon");
  await page.getByRole("tab", { name: "YouTube Music" }).click();
  await expect(page.getByTestId("top-result")).toContainText("Lemon");
  await page.getByTestId("top-result").getByRole("button", { name: "เพิ่มต่อคิว" }).click();
  const toast = page.getByText("เพิ่มแล้ว อยู่ลำดับที่ 1");
  await expect(toast).toBeVisible();
  const note = await box(toast);
  expect(note.y + note.height).toBeLessThanOrEqual(top);

  for (const link of ["ค้นหา", "ที่ถูกใจ", "ประวัติ"]) {
    await go(page, link);
    await expect(
      page.getByRole("navigation", { name: "เมนูหลัก" }).getByRole("link", { name: link, exact: true }),
    ).toHaveAttribute("aria-current", "page");
    await page.waitForLoadState("networkidle");
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const content = await box(page.getByTestId("page"));
    expect(content.y + content.height, link).toBeLessThanOrEqual(top);
  }
});
