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
import { expect, type Locator, type Page, test } from "@playwright/test";
import Redis from "ioredis";
import { signInThroughPopup } from "./support";

const GUILD = "953000000000000001";
const VOICE = "96";
const pim = { id: "499800000000000001", username: "pim", globalName: "Pim" };
const url = process.env.REDIS_URL ?? DEFAULT_REDIS_URL;
const redis = new Redis(url);
const bot = new Redis(url);
const received: PlayerCommand[] = [];
/** New per run: the Backend drops an older revision of an epoch it has seen. */
const EPOCH = `phone-e2e-${Date.now()}`;
let revision = 3000;

const track = (title: string) => ({
  uri: `https://music.youtube.com/watch?v=phone-${encodeURIComponent(title)}`,
  source: "youtubemusic" as const,
  title,
  author: "Narze Test",
  durationMs: 240_000,
  artworkUrl: null,
  requester: { id: pim.id, name: "Pim", avatarUrl: null },
});

/** The Bot's side of the contract: the key, then the event. Paused, so the seek bar stands still. */
async function publish(title: string | null, queue: string[] = ["Idol", "Yoru"]): Promise<void> {
  revision += 1;
  const state: PlayerState = {
    guildId: GUILD,
    current: title === null ? null : track(title),
    positionMs: 60_000,
    syncedAt: Date.now(),
    paused: true,
    volume: 40,
    loop: "off",
    twentyFourSeven: false,
    queue: title === null ? [] : queue.map(track),
    revision,
    epoch: EPOCH,
    lastSeekAt: null,
    voiceChannelId: VOICE,
  };
  await redis.set(RedisKeys.playerState(GUILD), JSON.stringify(state));
  await redis.publish(
    Channels.guildEvents,
    JSON.stringify({
      type: GuildEventTypes.playerState,
      guildId: GUILD,
      revision,
      sequence: revision,
      ts: Date.now(),
      data: state,
    }),
  );
}

test.beforeAll(async () => {
  await redis.sadd(RedisKeys.botGuilds, GUILD);
  await bot.subscribe(Channels.botCommands);
  bot.on("message", (_channel, raw) => {
    const command = PlayerCommandSchema.parse(JSON.parse(raw));
    // bot:commands is shared by every spec's pages: count only this spec's server.
    if (command.guildId !== GUILD) return;
    received.push(command);
    void redis.publish(Channels.botCommandResults, JSON.stringify({ id: command.id, ok: true }));
  });
});

test.afterAll(async () => {
  await redis.srem(RedisKeys.botGuilds, GUILD);
  await redis.del(RedisKeys.playerState(GUILD));
  await bot.quit();
  await redis.quit();
});

test.beforeEach(async ({ page }) => {
  received.length = 0;
  await publish("Lemon");
  await page.setViewportSize({ width: 390, height: 844 });
  await setFakeDiscordUser(pim, [{ id: GUILD, name: "Pocket Room", icon: null, owner: true }]);
  await signInThroughPopup(page, "Pim");
  await page.goto(`/guilds/${GUILD}`);
  await expect(page.getByTestId("now-title")).toHaveText("Lemon");
});

const player = (page: Page) => page.getByTestId("phone-player");
const bar = (page: Page) => page.getByTestId("playing-bar");
const fold = (page: Page) => page.getByRole("button", { name: "ย่อเพลงลง" });
const unfold = (page: Page) => bar(page).getByRole("button", { name: /เปิดหน้าเพลง/ });

const middle = async (locator: Locator) => {
  const box = await locator.boundingBox();
  if (!box) throw new Error("not on screen");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

/** Drags from the middle of `from`, in steps, as a finger does. */
async function drag(page: Page, from: Locator, dx: number, dy: number): Promise<void> {
  const { x, y } = await middle(from);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 12 });
  await page.mouse.up();
}

/** Folded: only the bar is left, and the page can be used. */
async function expectFolded(page: Page): Promise<void> {
  await expect(bar(page)).toBeVisible();
  await expect(player(page)).toHaveCount(0);
  await expect(page.locator("main")).not.toHaveAttribute("inert");
}

async function expectOpen(page: Page): Promise<void> {
  await expect(player(page)).toBeVisible();
  await expect(bar(page)).toHaveCount(0);
  await expect(page.locator("main")).toHaveAttribute("inert");
}

/** Folds the song page's player away and opens another page. */
async function onSearch(page: Page): Promise<void> {
  await fold(page).click();
  await expectFolded(page);
  await page.getByRole("navigation", { name: "เมนูหลัก" }).getByRole("link", { name: "ค้นหา", exact: true }).click();
  await expect(page).toHaveURL("/search");
  await expectFolded(page);
}

test("the song and all its controls fit one screen, upright, sideways and on a desktop (#188)", async ({ page }) => {
  // The longest it gets: a title of two lines.
  await publish("A very long song title that needs more than one line on any phone there is, and then some more");
  await expect(page.getByTestId("now-title")).toContainText("A very long");
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [667, 375],
    [844, 390],
    [1440, 900],
  ] as const) {
    await page.setViewportSize({ width, height });
    const at = `${width}x${height}`;
    // Past 900px the page has it, not the phone's player.
    await expect(player(page), at).toHaveCount(width > 900 ? 0 : 1);
    for (const control of [
      page.getByTestId("toggle-pause"),
      page.getByTestId("seek"),
      page.getByRole("button", { name: "ข้าม", exact: true }),
      page.getByRole("slider", { name: "ความดัง" }),
      page.getByRole("button", { name: "แจ้งเตือนฉัน" }),
    ]) {
      await expect(control, `${at} ${control}`).toBeInViewport({ ratio: 1 });
    }
    expect(await page.evaluate(() => window.scrollY), at).toBe(0);
  }
});

test("it folds and unfolds by button, and the page under it does not scroll or take focus (#188)", async ({ page }) => {
  await expectOpen(page);
  // Nothing under it takes focus: Tab stays in the player and the top bar.
  for (let i = 0; i < 25; i++) {
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => Boolean(document.activeElement?.closest("main, nav")))).toBe(false);
  }
  await onSearch(page);
  await unfold(page).click();
  await expectOpen(page);
  await expect(page).toHaveURL("/search");
  await expect(player(page)).toBeFocused();
  await page.mouse.move(200, 400);
  await page.mouse.wheel(0, 600);
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);

  await fold(page).click();
  await expectFolded(page);
  await expect(page).toHaveURL("/search");
  await expect(unfold(page)).toBeFocused();
});

test("it folds and unfolds by swipe; a short or sideways one leaves it as it was (#188)", async ({ page }) => {
  await onSearch(page);
  await drag(page, unfold(page), 0, -300);
  await expectOpen(page);
  // The press under the swipe did nothing by itself.
  expect(received).toEqual([]);

  const title = page.getByTestId("now-title");
  await drag(page, title, 160, 20);
  await page.waitForTimeout(600);
  await expectOpen(page);

  // Slowly, and not far.
  const { x, y } = await middle(title);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 50, { steps: 5 });
  // It follows the finger on the way.
  const top = await player(page).evaluate((el) => el.getBoundingClientRect().top);
  expect(top).toBeGreaterThan(100);
  await page.waitForTimeout(300);
  await page.mouse.up();
  await page.waitForTimeout(600);
  await expectOpen(page);

  // A swipe that begins on a button does not press it.
  await drag(page, page.getByTestId("toggle-pause"), 0, 200);
  await expectFolded(page);
  await expect(page).toHaveURL("/search");
  expect(received).toEqual([]);
});

test("a swipe over the seek bar or the volume moves neither, and a seek never folds the player (#188)", async ({
  page,
}) => {
  const seek = page.getByTestId("seek");
  const volume = page.getByRole("slider", { name: "ความดัง" });
  await expect(page.getByTestId("elapsed")).toHaveText("1:00");
  for (const slider of [seek, volume]) {
    for (const dy of [160, -160]) await drag(page, slider, 6, dy);
  }
  await page.waitForTimeout(600);
  await expectOpen(page);
  await expect(page.getByTestId("elapsed")).toHaveText("1:00");
  await expect(volume).toHaveValue("40");
  expect(received).toEqual([]);

  // Sideways first, then down: it is a seek, whatever comes after.
  const { x, y } = await middle(seek);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y, { steps: 6 });
  await page.mouse.move(x + 60, y + 200, { steps: 6 });
  await page.mouse.up();
  await expect.poll(() => received.map((c) => c.command.action)).toEqual(["seek"]);
  await expectOpen(page);
});

test("a drag that the browser takes over changes nothing (#188)", async ({ page }) => {
  const seek = page.getByTestId("seek");
  const cancel = () =>
    page.evaluate(() => {
      window.dispatchEvent(new PointerEvent("pointercancel", { pointerId: 1, isPrimary: true, bubbles: true }));
    });
  for (const [from, dx, dy] of [
    [seek, 80, 0],
    [page.getByTestId("now-title"), 0, 200],
  ] as const) {
    const { x, y } = await middle(from);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 8 });
    await cancel();
    await page.mouse.up();
    await page.waitForTimeout(600);
    await expectOpen(page);
  }
  await expect(page.getByTestId("elapsed")).toHaveText("1:00");
  expect(received).toEqual([]);
});

test("Back folds it over the page it was opened on, Forward unfolds it, and Escape folds it (#188)", async ({
  page,
}) => {
  await onSearch(page);
  await unfold(page).click();
  await expectOpen(page);
  await page.goBack();
  await expectFolded(page);
  await expect(page).toHaveURL("/search");
  await page.goForward();
  await expectOpen(page);
  await page.keyboard.press("Escape");
  await expectFolded(page);
  await expect(page).toHaveURL("/search");

  // The server's own page: folded, it leads to Home, and Back returns to it.
  await page.goto(`/guilds/${GUILD}`);
  await expectOpen(page);
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL("/");
  await expectFolded(page);
  await page.goBack();
  await expect(page).toHaveURL(`/guilds/${GUILD}`);
  await expectOpen(page);
});

test("the Queue opens over the player, and Escape closes one at a time (#188)", async ({ page }) => {
  await page.getByRole("button", { name: /^คิว/ }).click();
  const queue = page.getByRole("dialog", { name: "คิวเพลง" });
  await expect(queue.getByTestId("queue-row")).toHaveCount(2);
  // A question inside it closes alone.
  await queue.getByRole("button", { name: "ล้างคิว" }).click();
  await page.getByRole("dialog", { name: "ล้างคิวทั้งหมด?" }).getByRole("button", { name: "ยกเลิก" }).click();
  await expect(queue).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(queue).toHaveCount(0);
  await expectOpen(page);
});

test("the bell and Voice Command work in it, also over another page (#188)", async ({ page }) => {
  // Before the player opens there: the bell asks once whether it is blocked.
  await page.context().grantPermissions(["notifications"]);
  await page.evaluate(() => {
    const granted = { permission: "granted", requestPermission: async () => "granted" };
    (window as unknown as { Notification: unknown }).Notification = Object.assign(() => {}, granted);
  });
  await onSearch(page);
  await unfold(page).click();
  await expectOpen(page);
  const speak = page.getByRole("button", { name: "สั่งด้วยเสียง" }).or(page.getByTestId("voice-unsupported"));
  await expect(speak).toBeInViewport();
  // Not under the player: what is there at its middle is the top bar's.
  const { x, y } = await middle(speak);
  expect(
    await page.evaluate(([px, py]) => Boolean(document.elementFromPoint(px, py)?.closest("header")), [x, y] as const),
  ).toBe(true);

  const bell = page.getByRole("button", { name: "แจ้งเตือนฉัน" });
  await bell.click();
  await expect(bell).toHaveAttribute("aria-pressed", "true");
});

test("with reduced motion it changes state without sliding (#188)", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await onSearch(page);
  await unfold(page).click();
  const sheet = player(page);
  await expect(sheet).toBeVisible();
  expect(await sheet.evaluate((el) => [el.getAnimations().length, el.getBoundingClientRect().top])).toEqual([0, 60]);
  await expectOpen(page);

  // A swipe does the same, and nothing follows the finger.
  const { x, y } = await middle(page.getByTestId("now-title"));
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 150, { steps: 8 });
  expect(await sheet.evaluate((el) => el.getBoundingClientRect().top)).toBe(60);
  await page.mouse.up();
  await expectFolded(page);
});

test("the player leaves with the song, and the next one does not open it by itself (#188)", async ({ page }) => {
  await onSearch(page);
  await unfold(page).click();
  await expectOpen(page);
  await publish(null);
  await expect(player(page)).toHaveCount(0);
  await expect(bar(page)).toHaveCount(0);
  await expect(page.locator("main")).not.toHaveAttribute("inert");
  await expect(page).toHaveURL("/search");
  await publish("Gurenge");
  await expect(bar(page)).toContainText("Gurenge");
  await expectFolded(page);

  // On the server's page, no song means the idle stage, with the field that starts one.
  await page.goto(`/guilds/${GUILD}`);
  await expectOpen(page);
  await publish(null);
  await expect(page.getByRole("heading", { name: "ยังไม่มีเพลงเล่นอยู่" })).toBeVisible();
  await expect(page.getByLabel("ชื่อเพลงหรือลิงก์")).toBeVisible();
});

test.describe("with real touches", () => {
  test.use({ hasTouch: true, isMobile: true });

  test("a finger folds and unfolds it; the browser takes neither for a scroll (#188)", async ({ page }) => {
    const client = await page.context().newCDPSession(page);
    const swipe = async (from: Locator, dy: number) => {
      const { x, y } = await middle(from);
      await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
      for (let i = 1; i <= 10; i++) {
        await client.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [{ x, y: y + (dy * i) / 10 }],
        });
      }
      await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    };
    await onSearch(page);
    await swipe(unfold(page), -300);
    await expectOpen(page);
    await swipe(page.getByTestId("seek"), 200);
    await page.waitForTimeout(600);
    await expectOpen(page);
    await swipe(page.getByTestId("now-title"), 250);
    await expectFolded(page);
    expect(received).toEqual([]);
  });
});
