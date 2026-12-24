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

// The longest file by far, so its tests run side by side too: each worker has a server and people of its own.
test.describe.configure({ mode: "parallel" });
const WORKER = (process.env.TEST_PARALLEL_INDEX ?? "0").padStart(2, "0");
const GUILD = `9530000000000001${WORKER}`;
const VOICE = "96";
const pim = { id: `4998000000000001${WORKER}`, username: "pim", globalName: "Pim" };
const url = process.env.REDIS_URL ?? DEFAULT_REDIS_URL;
/** New for each share of the tests that a worker gets. */
let redis: Redis;
let bot: Redis;
const received: PlayerCommand[] = [];
/** The Bot answers every command with a refusal. */
let refusing = false;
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
async function publish(
  title: string | null,
  queue: string[] = ["Idol", "Yoru"],
  change: Partial<PlayerState> = {},
): Promise<PlayerState> {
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
    ...change,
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
  return state;
}

test.beforeAll(async () => {
  redis = new Redis(url);
  bot = new Redis(url);
  await redis.sadd(RedisKeys.botGuilds, GUILD);
  await bot.subscribe(Channels.botCommands);
  bot.on("message", (_channel, raw) => {
    const command = PlayerCommandSchema.parse(JSON.parse(raw));
    // bot:commands is shared by every spec's pages: count only this spec's server.
    if (command.guildId !== GUILD) return;
    received.push(command);
    void redis.publish(
      Channels.botCommandResults,
      JSON.stringify({ id: command.id, ...(refusing ? { ok: false, error: "failed" } : { ok: true, place: 1 }) }),
    );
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
  refusing = false;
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
  // It covers the whole screen, the top bar with it (#207).
  expect(await player(page).boundingBox()).toEqual({ x: 0, y: 0, width: 390, height: 844 });
  // Nothing under it takes focus: Tab stays in the player.
  for (let i = 0; i < 25; i++) {
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => Boolean(document.activeElement?.closest("main, nav, header")))).toBe(false);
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
  expect(top).toBeGreaterThan(40);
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
    await queue(page).getByText("Last one", { exact: true }).scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    await expect(queue(page).getByText("Last one", { exact: true }), at).toBeInViewport({ ratio: 1 });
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

test("what the server played before is under the Queue, and one press adds it again (#207)", async ({ page }) => {
  await page.route(`**/api/guilds/${GUILD}/songs?**`, (route) =>
    route.fulfill({
      json: {
        songs: ["Lemon", "Pretender"].map((title) => ({
          ...track(title),
          id: title,
          thumbnail: null,
          playedAt: Date.now() - 60_000,
        })),
        next: null,
      },
    }),
  );
  await pullUp(page).click();
  // Not the one that plays now, which is saved already.
  await queue(page).getByText("เล่นไปแล้ว 1 เพลง").click();
  await expect(queue(page).getByTestId("past-song")).toHaveText(/Pretender.*ขอโดย Pim/);
  await queue(page).getByRole("button", { name: "เพิ่ม Pretender อีกครั้ง" }).click();
  await expect
    .poll(() => received.map((c) => c.command))
    .toEqual([expect.objectContaining({ action: "play", query: track("Pretender").uri, next: false })]);
  await expectQueue(page, true);
});

test("its top row folds the player even with the Queue up, and changes the server (#207)", async ({ page }) => {
  await player(page)
    .getByRole("button", { name: /Pocket Room/ })
    .click();
  const servers = page.getByRole("dialog", { name: "เปลี่ยนเซิร์ฟเวอร์" });
  await expect(servers.getByText("Pocket Room")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(servers).toHaveCount(0);
  await expectOpen(page);
  await pullUp(page).click();
  await expectQueue(page, true);
  await page.waitForTimeout(500);
  await drag(page, player(page).getByRole("button", { name: /Pocket Room/ }), 0, 300);
  await expectFolded(page);
  await expect(servers).toHaveCount(0);
});

test("a drag in the list never moves a sheet, not even in a list too short to scroll (#189)", async ({ page }) => {
  await pullUp(page).click();
  await page.waitForTimeout(500);
  const first = queue(page).getByTestId("queue-row").first();
  for (const dy of [250, -250]) await drag(page, first.locator("b"), 0, dy);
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
  const nan = { id: `4998000000000002${WORKER}`, username: "nan", globalName: "Nan" };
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
  // At the end of the field that adds a song (#207).
  await player(page).getByRole("button", { name: "เพิ่มเพลง" }).click();
  const add = page.getByRole("dialog", { name: "เพิ่มเพลง" });
  const speak = add.getByRole("button", { name: "สั่งด้วยเสียง" }).or(add.getByTestId("voice-unsupported"));
  await expect(speak).toBeVisible();
  // Past the slide.
  await page.waitForTimeout(500);
  await expectReachable(speak, "voice");
  await add.getByRole("button", { name: "ปิด" }).click();
  await expect(add).toHaveCount(0);

  const bell = page.getByRole("button", { name: "แจ้งเตือนฉัน" });
  await bell.click();
  await expect(bell).toHaveAttribute("aria-pressed", "true");
});

test("a browser that refuses to show a notification keeps the page, and its bell is turned off (#187)", async ({
  page,
}) => {
  // As phone browsers do: allowed, and still not a constructor.
  await page.addInitScript(() => {
    const granted = { permission: "granted", requestPermission: async () => "granted" };
    (window as unknown as { Notification: unknown }).Notification = Object.assign(() => {}, granted);
  });
  await page.reload();
  const bell = page.getByRole("button", { name: "แจ้งเตือนฉัน" });
  await bell.click();
  await expect(bell).toHaveAttribute("aria-pressed", "true");
  await publish("Gurenge");
  await expect(page.getByTestId("now-title")).toHaveText("Gurenge");
  await expect(bell).toBeDisabled();
  await expect(bell).toHaveAttribute("aria-pressed", "false");
  // It does not promise it again after a reload.
  await page.reload();
  await expect(bell).toBeDisabled();
  await expect(bell).toHaveAttribute("aria-pressed", "false");
});

test("with reduced motion it changes state without sliding (#188)", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await onSearch(page);
  await unfold(page).click();
  const sheet = player(page);
  await expect(sheet).toBeVisible();
  expect(await sheet.evaluate((el) => [el.getAnimations().length, el.getBoundingClientRect().top])).toEqual([0, 0]);
  await expectOpen(page);

  // A swipe does the same, and nothing follows the finger.
  const { x, y } = await middle(page.getByTestId("now-title"));
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 150, { steps: 8 });
  expect(await sheet.evaluate((el) => el.getBoundingClientRect().top)).toBe(0);
  await page.mouse.up();
  await expectFolded(page);
});

test("a song whose Lavalink went away says it is coming back, until it plays again (#209)", async ({ page }) => {
  const line = player(page).getByTestId("voice-status");
  await expect(line).toHaveCount(0);
  await publish("Lemon", undefined, { recovering: true });
  await expect(line).toHaveText("เสียงหลุด กำลังต่อใหม่…");
  await publish("Lemon");
  await expect(line).toHaveCount(0);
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

  // On the server's page, no song means Home, which says so.
  await page.goto(`/guilds/${GUILD}`);
  await expectOpen(page);
  await publish(null);
  await expect(page.getByRole("heading", { name: "ยังไม่มีเพลงเล่น" })).toBeVisible();
  await expect(player(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
});

test("a player left open under another page does not open by itself after the song ended (#188)", async ({ page }) => {
  await onSearch(page);
  await unfold(page).click();
  await expectOpen(page);
  // The player covers every link: only another entry of the browser's history leaves it open.
  await page.evaluate(() => window.history.pushState(null, "", "/settings"));
  await expect(page).toHaveURL("/settings");
  await publish(null);
  await expect(bar(page)).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL("/search");
  await page.waitForTimeout(500);
  await expect(page).toHaveURL("/search");
  await publish("Gurenge");
  await expect(bar(page)).toContainText("Gurenge");
  await page.waitForTimeout(500);
  await expectFolded(page);
});

test("adding a song outlives the last one; folding the player still closes it (#189)", async ({ page }) => {
  await publish("Lemon", []);
  await onSearch(page);
  await unfold(page).click();
  await player(page).getByRole("button", { name: "เพิ่มเพลง" }).click();
  const add = page.getByRole("dialog", { name: "เพิ่มเพลง" });
  const field = add.getByRole("searchbox", { name: "ค้นหาเพลง ศิลปิน หรืออัลบั้ม" });
  await field.fill("lemon");
  await publish(null);
  await expect(player(page)).toHaveCount(0);
  await expect(field).toHaveValue("lemon");
  // The song that was picked in it starts: it stays for the next one.
  await publish("Gurenge", []);
  await expect(bar(page)).toContainText("Gurenge");
  await page.waitForTimeout(500);
  await expect(field).toHaveValue("lemon");
  await add.getByRole("button", { name: "ปิด" }).click();
  await expect(add).toHaveCount(0);
  // The button that opened it is gone: focus goes to the bar that is there now.
  await expect(unfold(page)).toBeFocused();

  await unfold(page).click();
  await player(page).getByRole("button", { name: "เพิ่มเพลง" }).click();
  await expect(add).toBeVisible();
  await page.goBack();
  await expect(add).toHaveCount(0);
  await expectFolded(page);
  await expect(unfold(page)).toBeFocused();
});

test("closing the add sheet gives the focus back to the open player, also where its button is gone (#207)", async ({
  page,
}) => {
  await publish("Lemon", []);
  const opener = player(page).getByRole("button", { name: "เพิ่มเพลง" });
  const add = page.getByRole("dialog", { name: "เพิ่มเพลง" });
  await opener.click();
  await add.getByRole("button", { name: "ปิด" }).click();
  await expect(add).toHaveCount(0);
  await expect(opener).toBeFocused();

  // The song ends and another starts: this player is a new one.
  await opener.click();
  await publish(null);
  await expect(player(page)).toHaveCount(0);
  await publish("Gurenge", []);
  await expect(player(page)).toBeVisible();
  await add.getByRole("button", { name: "ปิด" }).click();
  await expect(add).toHaveCount(0);
  await expect.poll(() => player(page).evaluate((el) => el.contains(document.activeElement))).toBe(true);

  // So it does from the button in the Queue, put away meanwhile.
  await pullUp(page).click();
  await queue(page).locator("button:not([inert])", { hasText: "เพิ่มเพลง" }).click();
  await page.keyboard.press("Escape");
  await expect(add).toHaveCount(0);
  await expect.poll(() => player(page).evaluate((el) => el.contains(document.activeElement))).toBe(true);
});

test("the add sheet belongs to its page: another address closes it (#207)", async ({ page }) => {
  await fold(page).click();
  await expect(page).toHaveURL("/");
  await page.getByTestId("guild-row").first().click();
  await expect(page).toHaveURL(`/guilds/${GUILD}`);
  await player(page).getByRole("button", { name: "เพิ่มเพลง" }).click();
  const add = page.getByRole("dialog", { name: "เพิ่มเพลง" });
  await expect(add).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL("/");
  await expect(add).toHaveCount(0);
  await expectFolded(page);
  await expect(unfold(page)).toBeFocused();
});

test("an added song is said over the open sheet, moves nothing in it, and is said on once it closes (#207)", async ({
  page,
}) => {
  await player(page).getByRole("button", { name: "เพิ่มเพลง" }).click();
  const add = page.getByRole("dialog", { name: "เพิ่มเพลง" });
  await add.getByRole("searchbox").fill("lemon");
  await add.getByRole("tab", { name: "YouTube Music" }).click();
  const card = add.getByTestId("top-result");
  await expect(card).toBeVisible();
  await page.waitForTimeout(500);
  const before = await card.boundingBox();
  await card.getByRole("button", { name: "เพิ่มต่อคิว" }).click();
  const said = page.getByText("เพิ่มแล้ว อยู่ลำดับที่ 1");
  await expect(said).toBeInViewport({ ratio: 1 });
  expect(await card.boundingBox()).toEqual(before);
  // On top, where it can be pressed and heard: not under the sheet's veil, nor in the page that is out of reach.
  expect(
    await said.evaluate((el) => {
      const { left, top, width, height } = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(left + width / 2, top + height / 2));
    }),
  ).toBe(true);
  await add.getByRole("button", { name: "ปิด" }).click();
  await expect(add).toHaveCount(0);
  await expect(said).toBeInViewport({ ratio: 1 });
});

test("a Voice Command begun in the player is heard and answered after the song ended (#188)", async ({ page }) => {
  await page.addInitScript(() => {
    class SlowRecognition {
      timer: ReturnType<typeof setTimeout> | undefined;
      onresult: ((event: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        this.timer = setTimeout(() => {
          const result = Object.assign([{ transcript: "ข้าม" }], { isFinal: true });
          this.onresult?.({ resultIndex: 0, results: [result] });
          this.onend?.();
        }, 2500);
      }
      stop() {}
      abort() {
        clearTimeout(this.timer);
        this.onend?.();
      }
    }
    Object.assign(window, { SpeechRecognition: SlowRecognition, webkitSpeechRecognition: SlowRecognition });
  });
  await page.reload();
  await expectOpen(page);
  await onSearch(page);
  await unfold(page).click();
  await expectOpen(page);
  await player(page).getByRole("button", { name: "เพิ่มเพลง" }).click();
  // Not the one in the field of the page under it.
  await page.getByRole("dialog", { name: "เพิ่มเพลง" }).getByRole("button", { name: "สั่งด้วยเสียง" }).click();
  const sheet = page.getByRole("dialog", { name: "สั่งด้วยเสียง" });
  await expect(sheet).toBeVisible();
  await publish(null);
  await expect(player(page)).toHaveCount(0);
  await expect(sheet.getByTestId("voice-outcome")).toHaveText("ข้ามเพลงแล้ว");
  expect(received.map((c) => c.command.action)).toEqual(["skip"]);
  await sheet.getByRole("button", { name: "ปิด" }).click();
  await expect(sheet).toHaveCount(0);
  // The field it is in outlives the song too.
  await expect(page.getByRole("dialog", { name: "เพิ่มเพลง" })).toBeVisible();
});

/** The modes of #198, by the names the picker gives them; `sheet` is the default. */
const MODES = {
  sheet: "แผ่นเลื่อน",
  remote: "รีโมต",
  split: "จอแบ่งครึ่ง",
  timeline: "เส้นเวลา",
  search: "ค้นหานำ",
} as const;
type Mode = keyof typeof MODES;
const OTHERS = ["remote", "split", "timeline", "search"] as const;

const modes = (page: Page) => player(page).getByRole("button", { name: "เลือกโหมด" });

async function choose(page: Page, mode: Mode): Promise<void> {
  await modes(page).click();
  const picker = page.getByRole("dialog", { name: "เลือกโหมด" });
  await picker.getByRole("button", { name: MODES[mode] }).click();
  await expect(player(page)).toHaveAttribute("data-face", mode);
  await expect(picker).toHaveCount(0);
}

/** On screen whole, and nothing lies over its middle. */
async function expectReachable(control: Locator, at: string): Promise<void> {
  await expect(control, at).toBeInViewport({ ratio: 1 });
  const { x, y } = await middle(control);
  expect(
    await control.evaluate((el, [px, py]) => el.contains(document.elementFromPoint(px, py)), [x, y] as const),
    at,
  ).toBe(true);
}

for (const mode of OTHERS) {
  test(`${mode} mode: chosen, kept over a reload, left again; pause and skip on screen at every size (#198)`, async ({
    page,
  }) => {
    await publish("A very long song title that needs more than one line on any phone there is, and then some more");
    await choose(page, mode);
    // The button that asked has the focus again.
    await expect(modes(page)).toBeFocused();
    await page.reload();
    await expect(player(page)).toHaveAttribute("data-face", mode);

    const pause = player(page).getByTestId("toggle-pause");
    const skip = player(page).getByRole("button", { name: "ข้าม", exact: true });
    for (const [width, height] of [
      [320, 568],
      [390, 844],
      [667, 375],
      [568, 320],
    ] as const) {
      await page.setViewportSize({ width, height });
      const at = `${mode} ${width}x${height}`;
      await expect(player(page), at).toHaveAttribute("data-face", mode);
      for (const control of [pause, skip, modes(page), fold(page)]) {
        await expectReachable(control, `${at} ${control}`);
        const box = await control.boundingBox();
        expect(Math.min(box?.width ?? 0, box?.height ?? 0), `${at} ${control}`).toBeGreaterThanOrEqual(44);
      }
      const cut = await player(page)
        // Not a row's swipe actions, which wait outside its clipped edge.
        .locator("button:not(.swipe-row__action), input")
        .evaluateAll((all) =>
          all
            .filter((el) => el.checkVisibility() && el.getBoundingClientRect().right > window.innerWidth)
            .map((el) => el.outerHTML.slice(0, 200)),
        );
      expect(cut, at).toEqual([]);
    }

    // The same live state and the same commands.
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(pause).toHaveAccessibleName("เล่นต่อ");
    await pause.click();
    await skip.click();
    await expect.poll(() => received.map((c) => c.command.action)).toEqual(["resume", "skip"]);
    await publish("Gurenge", ["Idol"], { paused: false });
    await expect(player(page).getByRole("heading", { level: 1 })).toHaveText("Gurenge");
    await expect(pause).toHaveAccessibleName("พัก");

    await choose(page, "sheet");
    await page.reload();
    await expect(player(page)).toHaveAttribute("data-face", "sheet");
  });

  test(`${mode} mode: folds and unfolds by button, swipe, Escape and Back, and stays chosen (#198)`, async ({
    page,
  }) => {
    await choose(page, mode);
    await onSearch(page);
    await unfold(page).click();
    await expectOpen(page);
    await expect(player(page)).toHaveAttribute("data-face", mode);
    await page.goBack();
    await expectFolded(page);
    await expect(page).toHaveURL("/search");
    await drag(page, unfold(page), 0, -300);
    await expectOpen(page);
    // The picker closes alone, then the player.
    await modes(page).click();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "เลือกโหมด" })).toHaveCount(0);
    await expectOpen(page);
    await page.keyboard.press("Escape");
    await expectFolded(page);
    await unfold(page).click();
    await expectOpen(page);
    // Nothing under it takes focus.
    for (let i = 0; i < 30; i++) {
      await page.keyboard.press("Tab");
      expect(await page.evaluate(() => Boolean(document.activeElement?.closest("main, nav, [inert]")))).toBe(false);
    }
    // Down from a button: it folds, and the button does nothing.
    await page.waitForTimeout(500);
    await drag(page, modes(page), 0, 300);
    await expectFolded(page);
    await expect(page.getByRole("dialog", { name: "เลือกโหมด" })).toHaveCount(0);
    expect(received).toEqual([]);
  });

  test(`${mode} mode without Control Permission says why, on screen at every size (#198)`, async ({ browser }) => {
    const nan = { id: `4998000000000002${WORKER}`, username: "nan", globalName: "Nan" };
    await setFakeDiscordUser(nan, [{ id: GUILD, name: "Pocket Room", icon: null, owner: false }]);
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await signInThroughPopup(page, "Nan");
    await page.goto(`/guilds/${GUILD}`);
    await choose(page, mode);
    const reason = player(page).getByTestId("control-reason");
    await expect(reason).toContainText("เข้าห้องเสียงก่อน");
    for (const [width, height] of [
      [320, 568],
      [390, 844],
      [667, 375],
    ] as const) {
      await page.setViewportSize({ width, height });
      await expectReachable(reason, `${mode} ${width}x${height}`);
    }
    // The reason is in the place of the controls.
    await expect(player(page).getByTestId("toggle-pause")).toHaveCount(0);
    await expect(player(page).getByTestId("seek")).toHaveCount(0);
    await context.close();
  });
}

test("the remote's keys are at least 88px, its volume adds up, and the Queue pulls up over it (#198)", async ({
  page,
}) => {
  // Its own button in the top row turns it on and off.
  const toggle = player(page).getByRole("button", { name: "โหมดรีโมต" });
  await toggle.click();
  await expect(player(page)).toHaveAttribute("data-face", "remote");
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(toggle).toBeFocused();
  const key = (name: string) => player(page).getByRole("button", { name, exact: true });
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [667, 375],
    [568, 320],
  ] as const) {
    await page.setViewportSize({ width, height });
    for (const name of ["เล่นต่อ", "ข้าม", "เบาลง", "ดังขึ้น"]) {
      const at = `${name} ${width}x${height}`;
      await expectReachable(key(name), at);
      const box = await key(name).boundingBox();
      expect(Math.min(box?.width ?? 0, box?.height ?? 0), at).toBeGreaterThanOrEqual(88);
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await key("ดังขึ้น").click();
  await key("ดังขึ้น").click();
  await expect(player(page).getByText("60", { exact: true })).toBeVisible();
  await expect.poll(() => received.map((c) => c.command)).toEqual([{ action: "volume", volume: 60 }]);

  // A swipe that begins on a key does not press it.
  await drag(page, key("ข้าม"), 0, -250);
  await expectQueue(page, true);
  await page.keyboard.press("Escape");
  await expectQueue(page, false);
  expect(received).toHaveLength(1);
  await toggle.click();
  await expect(player(page)).toHaveAttribute("data-face", "sheet");
});

for (const mode of ["remote", "split"] as const) {
  test(`${mode} mode: why a command failed is said once, and leaves again (#198)`, async ({ page }) => {
    await choose(page, mode);
    refusing = true;
    if (mode === "remote") await player(page).getByRole("button", { name: "ข้าม", exact: true }).click();
    else await player(page).getByTestId("seek").click();
    const message = player(page).getByTestId("control-message");
    await expect(message).toHaveText("ทำไม่สำเร็จ ลองอีกครั้ง");
    await expect(message).toHaveCount(0, { timeout: 8000 });
    // Back in its place: the artist.
    await expect(player(page).getByText("Narze Test", { exact: true }).first()).toBeVisible();
  });
}

test("the split screen has the Queue and a search under the controls, and no swipe up (#198)", async ({ page }) => {
  await choose(page, "split");
  await expect(player(page).getByTestId("queue-row")).toHaveCount(2);
  await expect(page.getByTestId("phone-queue")).toHaveCount(0);
  await drag(page, page.getByTestId("now-title"), 0, -250);
  // In the lower half a drag is the list's, up or down.
  const title = player(page).getByTestId("queue-row").first().locator("b");
  await drag(page, title, 0, 250);
  await page.waitForTimeout(600);
  await expectOpen(page);
  expect(received).toEqual([]);

  await player(page).getByRole("button", { name: "ลบ Idol ออกจากคิว" }).click();
  await expect
    .poll(() => received.map((c) => c.command))
    .toEqual([{ action: "remove", index: 0, uri: track("Idol").uri }]);
  await player(page).getByRole("tab", { name: "เพิ่มเพลง" }).click();
  await expect(player(page).getByRole("searchbox")).toBeVisible();
  await expect(player(page).getByTestId("toggle-pause")).toBeInViewport({ ratio: 1 });
});

test("the timeline has the songs before, now, and when each song in the Queue starts (#198)", async ({ page }) => {
  const past = (title: string, minutesAgo: number) => ({
    ...track(title),
    id: title,
    thumbnail: null,
    playedAt: Date.now() - minutesAgo * 60_000,
    requester: title === "Pretender" ? null : { id: pim.id, name: "Pim", avatarUrl: null },
  });
  // Newest first; the one playing now is saved already.
  await page.route(`**/api/guilds/${GUILD}/songs?**`, (route) =>
    route.fulfill({ json: { songs: [past("Lemon", 1), past("Pretender", 5), past("Racing", 9)], next: null } }),
  );
  await publish("Lemon", ["Idol", "Yoru"]);
  await choose(page, "timeline");
  const next = page.getByTestId("timeline-next");
  await expect(page.getByTestId("timeline-past")).toHaveText([/Racing.*ขอโดย Pim/, /Pretender.*Narze Test/]);
  await expect(next).toHaveText([/พักอยู่.*Idol/, /พักอยู่.*Yoru/]);

  // 3 minutes of this song are left; the next one has 4.
  const { syncedAt } = await publish("Lemon", ["Idol", "Yoru"], { paused: false });
  // Written by the page itself, whose Intl and time zone may not be the test's. It also moves the time to its
  // own clock, which may take it over a minute's edge.
  const about = async (minutes: number) => {
    const at = syncedAt + minutes * 60_000;
    const written = await page.evaluate(
      (times) => {
        const clock = new Intl.DateTimeFormat("th-TH", { hour: "2-digit", minute: "2-digit" });
        return times.map((time) => clock.format(time));
      },
      [at, at + 2_000],
    );
    return new RegExp(`^(${written.join("|")})`);
  };
  await expect(next.nth(0)).toHaveText(await about(3));
  await expect(next.nth(1)).toHaveText(await about(7));
  await expect(player(page).getByText("คิวหมด")).toBeVisible();
  await publish("Lemon", ["Idol", "Yoru"], { paused: false, loop: "track" });
  await expect(next.nth(0)).toHaveText(/^–/);

  // The first has nowhere to go up to, but keeps the focus.
  const first = player(page).getByRole("button", { name: "เลื่อน Idol ขึ้น" });
  await expect(first).toHaveAttribute("aria-disabled", "true");
  await first.click({ force: true });
  await player(page).getByRole("button", { name: "เลื่อน Yoru ขึ้น" }).click();
  const remove = player(page).getByRole("button", { name: "ลบ Idol ออกจากคิว" });
  await remove.focus();
  await page.keyboard.press("Enter");
  await expect
    .poll(() => received.map((c) => c.command))
    .toEqual([
      { action: "move", from: 1, to: 0, uri: track("Yoru").uri },
      { action: "remove", index: 0, uri: track("Idol").uri },
    ]);
  // Its row goes, and the focus stays among the rows.
  await publish("Lemon", ["Yoru"]);
  await expect(next).toHaveCount(1);
  await expect(player(page).getByRole("button", { name: "ลบ Yoru ออกจากคิว" })).toBeFocused();
});

test("in the timeline a second quick press does not move a song from where it no longer is (#198)", async ({
  page,
}) => {
  await publish("Lemon", ["Idol", "Yoru", "Racing"]);
  await choose(page, "timeline");
  const up = player(page).getByRole("button", { name: "เลื่อน Racing ขึ้น" });
  const moves = () => received.map((c) => c.command);
  const first = { action: "move", from: 2, to: 1, uri: track("Racing").uri };
  await up.click();
  await up.click();
  await expect.poll(moves).toEqual([first]);
  // Answered, but the Queue it makes is not here yet.
  await page.waitForTimeout(500);
  await up.click();
  await page.waitForTimeout(500);
  expect(moves()).toEqual([first]);
  await publish("Lemon", ["Idol", "Racing", "Yoru"]);
  await expect(page.getByTestId("timeline-next").nth(1)).toContainText("Racing");
  await up.click();
  const second = { action: "move", from: 1, to: 0, uri: track("Racing").uri };
  await expect.poll(moves).toEqual([first, second]);

  // Refused: nothing is on its way, so the next press counts.
  await publish("Lemon", ["Racing", "Idol", "Yoru"]);
  await expect(page.getByTestId("timeline-next").nth(0)).toContainText("Racing");
  refusing = true;
  const other = player(page).getByRole("button", { name: "เลื่อน Yoru ขึ้น" });
  await other.click();
  await expect(player(page).getByTestId("control-message")).toBeVisible();
  await other.click();
  await expect.poll(() => received.length).toBe(4);
});

test("a long timeline starts at now, scrolls under its keys, and has a way back (#198)", async ({ page }) => {
  await publish("Lemon", ["Idol", ...Array.from({ length: 30 }, (_, i) => `Song ${i}`), "Last one"]);
  await choose(page, "timeline");
  const now = player(page).getByRole("heading", { level: 1, name: "Lemon" });
  await expect(now).toBeInViewport();
  await expect(page.getByTestId("timeline-next").first()).toBeInViewport();
  const back = player(page).getByRole("button", { name: "กลับไปที่ตอนนี้" });
  await expect(back).toHaveCount(0);
  await player(page).getByText("Last one").scrollIntoViewIfNeeded();
  await expect(player(page).getByTestId("toggle-pause")).toBeInViewport({ ratio: 1 });
  await back.click();
  await expect(now).toBeInViewport();
  await expect(back).toHaveCount(0);
});

test("search first keeps its field at the bottom, plays what it finds, and opens the Queue (#198)", async ({
  page,
}) => {
  await choose(page, "search");
  const field = player(page).getByRole("searchbox", { name: "ค้นหาเพลง ศิลปิน หรืออัลบั้ม" });
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [667, 375],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expectReachable(field, `${width}x${height}`);
    const box = await field.boundingBox();
    expect(height - (box?.y ?? 0) - (box?.height ?? 0), `${width}x${height}`).toBeLessThanOrEqual(16);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await field.fill("lemon");
  await player(page).getByRole("tab", { name: "YouTube Music" }).click();
  await player(page).getByTestId("top-result").getByRole("button", { name: "เพิ่มต่อคิว" }).click();
  await expect.poll(() => received.map((c) => c.command.action)).toEqual(["play"]);
  await expect(page.getByText("เพิ่มแล้ว อยู่ลำดับที่ 1")).toBeInViewport();
  await expect(field).toBeInViewport({ ratio: 1 });

  const opener = player(page).getByRole("button", { name: /^คิว/ });
  await opener.click();
  // With the controls its one line of the song has no room for.
  const sheet = page.getByRole("dialog", { name: "คิวและปุ่มควบคุม" });
  await expect(sheet.getByTestId("queue-row")).toHaveCount(2);
  await expect(sheet.getByTestId("seek")).toBeVisible();
  await expect(sheet.getByRole("slider", { name: "ความดัง" })).toBeVisible();
  await expect(sheet.getByRole("button", { name: "สลับคิว" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expectOpen(page);
  await expect(opener).toBeFocused();
});

test("only the chosen mode's code is loaded, and one that cannot load leaves the player as it was (#198)", async ({
  page,
}) => {
  await choose(page, "remote");
  const scripts: Array<Promise<string>> = [];
  page.on("response", (res) => {
    if (res.url().endsWith(".js")) scripts.push(res.text().catch(() => ""));
  });
  /** Words that only one mode's code has. */
  const loaded = async (word: string) => (await Promise.all(scripts)).some((text) => text.includes(word));
  await page.reload();
  await expect(player(page)).toHaveAttribute("data-face", "remote");
  await page.waitForLoadState("networkidle");
  expect(scripts.length).toBeGreaterThan(0);
  expect(await loaded("timeline-next")).toBe(false);
  expect(await loaded("data-typing")).toBe(false);

  await page.route("**/_next/static/**/*.js*", (route) => route.abort());
  await modes(page).click();
  const picker = page.getByRole("dialog", { name: "เลือกโหมด" });
  await picker.getByRole("button", { name: MODES.timeline }).click();
  await expect(picker.getByRole("alert")).toHaveText("เปิดโหมดนี้ไม่ได้ โหลดหน้าใหม่แล้วลองอีกครั้ง");
  await expect(player(page)).toHaveAttribute("data-face", "remote");
  await page.unroute("**/_next/static/**/*.js*");
  await page.reload();
  await expect(player(page)).toHaveAttribute("data-face", "remote");
  await choose(page, "timeline");
  expect(await loaded("timeline-next")).toBe(true);
  expect(await loaded("data-typing")).toBe(false);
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

  test("a finger scrolls the timeline, also over its volume, and folds it from the keys (#198)", async ({ page }) => {
    await publish("Lemon", ["Idol", ...Array.from({ length: 30 }, (_, i) => `Song ${i}`)]);
    await choose(page, "timeline");
    const swipe = await finger(page);
    const line = player(page).locator("[data-own-scroll]");
    const scrolled = () => line.evaluate((el) => el.scrollTop);
    await swipe(player(page).getByRole("slider", { name: "ความดัง" }), -150);
    await expect.poll(scrolled).toBeGreaterThan(50);
    await expect(player(page).getByRole("slider", { name: "ความดัง" })).toHaveValue("40");
    await swipe(page.getByTestId("timeline-next").first(), 300);
    await expect.poll(scrolled).toBeLessThan(20);
    // At the top of the line a pull is still the line's, not the player's.
    await swipe(page.getByTestId("timeline-next").first(), 200);
    await page.waitForTimeout(600);
    await expectOpen(page);
    await swipe(player(page).getByTestId("toggle-pause"), 20);
    await page.waitForTimeout(600);
    await expectOpen(page);
    await swipe(modes(page), 250);
    await expectFolded(page);
    expect(received).toEqual([]);
  });
});
