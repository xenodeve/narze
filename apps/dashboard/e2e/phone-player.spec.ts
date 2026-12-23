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
      // Not under the Queue's edge (#189).
      const { x, y } = await middle(control);
      expect(
        await page.evaluate(
          ([px, py]) => Boolean(document.elementFromPoint(px, py)?.closest('[data-testid="phone-queue"]')),
          [x, y] as const,
        ),
        `${at} ${control}`,
      ).toBe(false);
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

const queue = (page: Page) => page.getByTestId("phone-queue");
const pullUp = (page: Page) => page.getByRole("button", { name: /^เปิดคิว/ });
const pushDown = (page: Page) => page.getByRole("button", { name: "ย่อคิวลง" });

/** Up: it covers the player, which cannot be reached. Down: only its edge is there. */
async function expectQueue(page: Page, up: boolean): Promise<void> {
  await expect(queue(page)).toHaveAttribute("data-up", String(up));
  await expect(queue(page).getByTestId("queue")).toHaveCount(up ? 1 : 0);
  await expectOpen(page);
}

test("the Queue opens and closes by button and by swipe, and Escape closes one thing at a time (#189)", async ({
  page,
}) => {
  await expect(pullUp(page)).toContainText("ถัดไป Idol");
  await expect(pullUp(page)).toContainText("2 ในคิว");
  await pullUp(page).focus();
  await page.keyboard.press("Enter");
  await expectQueue(page, true);
  await expect(queue(page).getByTestId("queue-row")).toHaveCount(2);
  await expect(pushDown(page)).toBeFocused();
  // Nothing under it takes focus.
  for (let i = 0; i < 25; i++) {
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => Boolean(document.activeElement?.closest("main, nav, [inert]")))).toBe(false);
  }
  await pushDown(page).click();
  await expectQueue(page, false);
  await expect(pullUp(page)).toBeFocused();

  // Up from its edge, and from the song above it.
  for (const from of [pullUp(page), page.getByTestId("now-title")]) {
    await drag(page, from, 0, -250);
    await expectQueue(page, true);
    await page.waitForTimeout(500);
    // Not far, and slowly: it stays.
    const { x, y } = await middle(pushDown(page));
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + 60, { steps: 5 });
    expect(await queue(page).evaluate((el) => el.getBoundingClientRect().top)).toBeGreaterThan(100);
    await page.waitForTimeout(300);
    await page.mouse.up();
    await page.waitForTimeout(500);
    await expectQueue(page, true);
    await drag(page, pushDown(page), 0, 250);
    await expectQueue(page, false);
  }

  // A swipe that begins on a button in it does not press it; it closes the Queue, not the player.
  await pullUp(page).click();
  await page.waitForTimeout(500);
  await drag(page, queue(page).getByTestId("toggle-pause"), 0, 250);
  await expectQueue(page, false);
  expect(received).toEqual([]);

  // A question inside it closes alone, then the Queue, then the player.
  await pullUp(page).click();
  await queue(page).getByRole("button", { name: "ล้างคิว" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "ล้างคิวทั้งหมด?" })).toBeHidden();
  await expectQueue(page, true);
  await page.keyboard.press("Escape");
  await expectQueue(page, false);
  await page.keyboard.press("Escape");
  await expectFolded(page);
  expect(received).toEqual([]);
});

test("a long Queue scrolls between the song and its keys, which stay and work (#189)", async ({ page }) => {
  await publish("Lemon", ["Idol", ...Array.from({ length: 30 }, (_, i) => `Song ${i}`), "Last one"]);
  await expect(pullUp(page)).toContainText("32 ในคิว");
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [667, 375],
  ] as const) {
    await page.setViewportSize({ width, height });
    const at = `${width}x${height}`;
    // Held sideways its button is at the top.
    await page
      .getByRole("button", { name: /^(เปิด)?คิว/ })
      .filter({ visible: true })
      .click();
    await expectQueue(page, true);
    await queue(page).getByText("Last one").scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    await expect(queue(page).getByText("Last one"), at).toBeInViewport({ ratio: 1 });
    for (const control of [
      queue(page).getByRole("button", { name: /^วนซ้ำ/ }),
      queue(page).getByRole("button", { name: "สลับคิว" }),
      queue(page).getByRole("button", { name: "ปรับความดัง" }),
      queue(page).getByRole("button", { name: "เพิ่มเพลง" }),
      queue(page).getByTestId("toggle-pause"),
      pushDown(page),
    ]) {
      await expect(control, `${at} ${control}`).toBeInViewport({ ratio: 1 });
      // On top, not under something, and big enough for a finger.
      const { x, y } = await middle(control);
      expect(
        await control.evaluate((el, [px, py]) => el.contains(document.elementFromPoint(px, py)), [x, y] as const),
        `${at} ${control}`,
      ).toBe(true);
      const box = await control.boundingBox();
      expect(Math.min(box?.width ?? 0, box?.height ?? 0), `${at} ${control}`).toBeGreaterThanOrEqual(44);
    }
    await pushDown(page).click();
    await expectQueue(page, false);
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await pullUp(page).click();
  await queue(page).getByRole("button", { name: /^วนซ้ำ/ }).click();
  await queue(page).getByRole("button", { name: "สลับคิว" }).click();
  await expect.poll(() => received.map((c) => c.command.action)).toEqual(["loop", "shuffle"]);
  await queue(page).getByRole("button", { name: "ปรับความดัง" }).click();
  const volume = page.getByRole("dialog", { name: "ความดัง" });
  await volume.getByRole("slider", { name: "ความดัง" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => received.at(-1)?.command).toEqual({ action: "volume", volume: 41 });
  await volume.getByRole("button", { name: "ปิด" }).click();
  await expect(volume).toHaveCount(0);
  await expect(queue(page).getByRole("button", { name: "ปรับความดัง" })).toBeFocused();
  await queue(page).getByRole("button", { name: "เพิ่มเพลง" }).click();
  const add = page.getByRole("dialog", { name: "เพิ่มเพลง" });
  await expect(add.getByRole("searchbox", { name: "ค้นหาเพลง ศิลปิน หรืออัลบั้ม" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(add).toHaveCount(0);
  await expectQueue(page, true);
});

test("a drag in the list never moves a sheet, not even in a list too short to scroll (#189)", async ({ page }) => {
  await pullUp(page).click();
  await page.waitForTimeout(500);
  const first = queue(page).getByTestId("queue-row").first();
  for (const dy of [250, -250]) await drag(page, first.locator("[class*=trackTitle]"), 0, dy);
  await page.waitForTimeout(600);
  await expectQueue(page, true);
  expect(received).toEqual([]);

  // By its handle the row moves, and nothing else does.
  await drag(page, first.getByRole("button", { name: /^ย้าย Idol/ }), 0, 90);
  await expect
    .poll(() => received.map((c) => c.command))
    .toEqual([{ action: "move", from: 0, to: 2, uri: track("Idol").uri }]);
  await page.waitForTimeout(600);
  await expectQueue(page, true);
});

test("without Control Permission the Queue opens to look at, with the reason and no keys (#189)", async ({
  browser,
}) => {
  const nan = { id: "499800000000000002", username: "nan", globalName: "Nan" };
  await setFakeDiscordUser(nan, [{ id: GUILD, name: "Pocket Room", icon: null, owner: false }]);
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await signInThroughPopup(page, "Nan");
  await page.goto(`/guilds/${GUILD}`);
  await expect(page.getByTestId("phone-player").getByTestId("control-reason")).toBeVisible();
  await expect(page.getByRole("button", { name: "เพิ่มเพลง" })).toHaveCount(0);
  await pullUp(page).click();
  await expect(queue(page).getByTestId("queue-row")).toHaveCount(2);
  await expect(queue(page).getByRole("status")).toContainText("เข้าห้องเสียงก่อน");
  for (const name of ["ล้างคิว", "สลับคิว", "ปรับความดัง", "เพิ่มเพลง"]) {
    await expect(queue(page).getByRole("button", { name })).toHaveCount(0);
  }
  await context.close();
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

  /** Swipes up or down with a real touch, which the browser may take for a scroll. */
  async function finger(page: Page) {
    const client = await page.context().newCDPSession(page);
    return async (from: Locator, dy: number) => {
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
  }

  test("a finger folds and unfolds it; the browser takes neither for a scroll (#188)", async ({ page }) => {
    const swipe = await finger(page);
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

  test("a finger opens the Queue, scrolls it, reorders in it and closes it (#189)", async ({ page }) => {
    await publish("Lemon", ["Idol", ...Array.from({ length: 30 }, (_, i) => `Song ${i}`)]);
    await expect(pullUp(page)).toContainText("31 ในคิว");
    const swipe = await finger(page);
    await swipe(pullUp(page), -300);
    await expectQueue(page, true);
    await page.waitForTimeout(500);

    const list = queue(page).locator("[data-queue-list]");
    const scrolled = () => list.evaluate((el) => el.scrollTop);
    // Down at the very top: the list has nothing above, and still does not hand it to the sheet.
    await swipe(queue(page).getByText("Song 1", { exact: true }), 250);
    await page.waitForTimeout(600);
    await expectQueue(page, true);
    await swipe(queue(page).getByRole("button", { name: /^ย้าย Idol/ }), 90);
    await expect
      .poll(() => received.map((c) => c.command))
      .toEqual([{ action: "move", from: 0, to: 2, uri: track("Idol").uri }]);
    expect(await scrolled()).toBe(0);
    await expectQueue(page, true);

    await swipe(queue(page).getByText("Song 5", { exact: true }), -250);
    await expect.poll(scrolled).toBeGreaterThan(50);
    await expectQueue(page, true);

    await swipe(pushDown(page), 300);
    await expectQueue(page, false);
    expect(received).toHaveLength(1);
  });
});
