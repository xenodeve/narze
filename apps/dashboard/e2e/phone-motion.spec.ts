import { setFakeDiscordUser } from "@narze/fake-discord";
import {
  Channels,
  DEFAULT_REDIS_URL,
  type GuildEvent,
  GuildEventTypes,
  PlayerCommandSchema,
  type PlayerState,
  RedisKeys,
  type Track,
} from "@narze/shared";
import { expect, type Page, test } from "@playwright/test";
import Redis from "ioredis";
import { moving, signInThroughPopup } from "./support";

/** The phone's own moments of DESIGN.md §7 (#208): where each ends, that it can be cut short, and that it is not played again. */
const HERE = "956000000000000001";
const THERE = "956000000000000002";
const QUIET = "956000000000000003";
const NAMES = { [HERE]: "Pocket Room", [THERE]: "Game Night", [QUIET]: "Reading Room" };
const VOICE = "96";
const joy = { id: "499620000000000001", username: "joy", globalName: "Joy" };
const url = process.env.REDIS_URL ?? DEFAULT_REDIS_URL;
const redis = new Redis(url);
const bot = new Redis(url);
/** New per run: the Backend drops an older revision of an epoch it has seen. */
const EPOCH = `phone-motion-${Date.now()}`;
let revision = 0;

const track = (title: string): Track => ({
  uri: `https://music.youtube.com/watch?v=motion-${encodeURIComponent(title)}`,
  source: "youtubemusic",
  title,
  author: `${title} Artist`,
  durationMs: 240_000,
  artworkUrl: null,
  requester: { id: joy.id, name: "Joy", avatarUrl: null },
});

/** The Bot's side: the key, then the event. Paused, so that nothing on the page moves by itself. */
async function publish(title: string | null, queue: string[] = ["Idol", "Yoru"], guildId = HERE, change = {}) {
  revision += 1;
  const state: PlayerState = {
    guildId,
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
  const summary = { playing: false, title, queueLength: state.queue.length, voiceChannelId: VOICE };
  await redis.set(RedisKeys.playerState(guildId), JSON.stringify(state));
  await redis.set(RedisKeys.playerSummary(guildId), JSON.stringify(summary));
  const event: GuildEvent = {
    type: GuildEventTypes.playerState,
    guildId,
    revision,
    sequence: revision,
    ts: Date.now(),
    data: state,
  };
  await redis.publish(Channels.guildEvents, JSON.stringify(event));
}

test.use({ viewport: { width: 390, height: 844 } });

test.beforeAll(async () => {
  for (const id of Object.keys(NAMES)) {
    await redis.sadd(RedisKeys.botGuilds, id);
    await redis.hset(RedisKeys.voiceStates(id), joy.id, VOICE);
  }
  await bot.subscribe(Channels.botCommands);
  bot.on("message", (_channel, raw) => {
    const { id, guildId } = PlayerCommandSchema.parse(JSON.parse(raw));
    if (guildId in NAMES) void redis.publish(Channels.botCommandResults, JSON.stringify({ id, ok: true }));
  });
});

test.afterAll(async () => {
  for (const id of Object.keys(NAMES)) {
    await redis.srem(RedisKeys.botGuilds, id);
    await redis.del(RedisKeys.playerState(id), RedisKeys.playerSummary(id), RedisKeys.voiceStates(id));
  }
  await Promise.all([bot.quit(), redis.quit()]);
});

test.beforeEach(async ({ page }) => {
  await publish("Lemon");
  await publish("Gurenge", ["Racing", "Pretender"], THERE);
  await publish(null, [], QUIET);
  // The songs to start from, slow enough to see whether they are asked for again.
  await page.route("**/api/history/top?**", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 200));
    const songs = ["Often one", "Often two"].map((title) => ({
      title,
      artist: "Someone",
      uri: track(title).uri,
      thumbnail: null,
      durationMs: 200_000,
      playCount: 9,
    }));
    await route.fulfill({ json: songs }).catch(() => {});
  });
  await setFakeDiscordUser(
    joy,
    Object.entries(NAMES).map(([id, name]) => ({ id, name, icon: null, owner: true })),
  );
  await signInThroughPopup(page, "Joy");
  await page.goto(`/guilds/${HERE}`);
  await expect(page.getByTestId("now-title")).toHaveText("Lemon");
  await expect(page.locator("main").getByTestId("top-played")).toHaveCount(2);
});

const player = (page: Page) => page.getByTestId("phone-player");
const bar = (page: Page) => page.getByTestId("playing-bar");
const queue = (page: Page) => page.getByTestId("phone-queue");
const fold = (page: Page) => page.getByRole("button", { name: "ย่อเพลงลง" });
const unfold = (page: Page) => bar(page).getByRole("button", { name: /เปิดหน้าเพลง/ });
const pullUp = (page: Page) => page.getByRole("button", { name: /^เปิดคิว/ });

async function onSearch(page: Page): Promise<void> {
  await fold(page).click();
  await expect(player(page)).toHaveCount(0);
  await page.getByRole("navigation", { name: "เมนูหลัก" }).getByRole("link", { name: "ค้นหา", exact: true }).click();
  await expect(page).toHaveURL("/search");
}

/** What `look` finds on the page in every frame, until the returned function is called; the same twice in a row is said once. */
async function watch<T>(page: Page, look: () => T): Promise<() => Promise<T[]>> {
  await page.evaluate(`{
    const all = (window.__seen = []);
    const look = ${look};
    const tick = () => {
      if (window.__seen !== all) return;
      const now = look();
      if (JSON.stringify(now) !== JSON.stringify(all.at(-1))) all.push(now);
      requestAnimationFrame(tick);
    };
    tick();
  }`);
  return () => page.evaluate("(() => { const all = window.__seen; window.__seen = null; return all; })()");
}

/** Where the player's top edge is in every frame; null while there is none. */
const tops = (page: Page) =>
  watch(page, () => {
    const el = document.querySelector('[data-testid="phone-player"]');
    return el && Math.round(el.getBoundingClientRect().top);
  });

test("a mode picked with the Queue up takes the Queue down, and the button keeps the focus (#207)", async ({
  page,
}) => {
  const remote = player(page).getByRole("button", { name: "โหมดรีโมต" });
  for (const face of ["remote", "sheet"]) {
    await pullUp(page).click();
    await expect(queue(page)).toHaveAttribute("data-up", "true");
    await remote.click();
    await expect(player(page)).toHaveAttribute("data-face", face);
    await expect(queue(page)).toHaveAttribute("data-up", "false");
    await expect(remote).toBeFocused();
  }
  // The same mode again: what was asked for is to see it.
  await pullUp(page).click();
  await player(page).getByRole("button", { name: "เลือกโหมด" }).click();
  await page.getByRole("dialog", { name: "เลือกโหมด" }).getByRole("button", { name: "แผ่นเลื่อน" }).click();
  await expect(queue(page)).toHaveAttribute("data-up", "false");
});

test("folded on its server's page it shows Home once: what is under it stays, and loads nothing again (#207)", async ({
  page,
}) => {
  const songs = await watch(page, () => document.querySelectorAll('main [data-testid="top-played"]').length);
  await fold(page).click();
  await expect(page).toHaveURL("/");
  await expect(player(page)).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(await songs()).toEqual([2]);
  expect(await moving(page)).toEqual([]);

  // It is Home from here on: another server is picked there without leaving it, and the page can be loaded again.
  await page.getByTestId("current-guild").click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /Reading Room/ })
    .click();
  await expect(page.locator("main").getByRole("heading", { name: "ยังไม่มีเพลงเล่น" })).toBeVisible();
  await expect(page).toHaveURL("/");
  await page.reload();
  await expect(page.locator("main").getByRole("heading", { name: "ยังไม่มีเพลงเล่น" })).toBeVisible();
});

/** The player's slide, stopped `ms` after it begins. */
const stopSlideAt = (page: Page, ms: number) =>
  page.evaluate((at) => {
    addEventListener(
      "transitionrun",
      (e) => {
        const el = e.target as Element;
        if (!el.matches('[data-testid="phone-player"]')) return;
        for (const a of el.getAnimations()) {
          a.pause();
          a.currentTime = at;
        }
      },
      { once: true, capture: true },
    );
  }, ms);

const topOf = (page: Page) => player(page).evaluate((el) => Math.round(el.getBoundingClientRect().top));

test("a slide that is cut short goes on from where it is, by button and by finger (#208)", async ({ page }) => {
  await onSearch(page);
  await stopSlideAt(page, 80);
  await unfold(page).click();
  await expect.poll(async () => (await moving(page)).length).toBe(0);
  const top = await topOf(page);
  expect(top).toBeGreaterThan(100);
  expect(top).toBeLessThan(600);

  // Held there, and moved from there.
  await page.mouse.move(200, 780);
  await page.mouse.down();
  await page.mouse.move(200, 800, { steps: 4 });
  expect(Math.abs((await topOf(page)) - top - 20)).toBeLessThanOrEqual(10);
  await page.waitForTimeout(200);
  await page.mouse.up();
  await expect.poll(() => topOf(page)).toBe(0);
  await expect(bar(page)).toHaveCount(0);
  // Nothing is left of the slide.
  await expect(player(page)).not.toHaveAttribute("style", /transform/);

  const seen = await tops(page);
  await page.evaluate(async () => {
    document.querySelector<HTMLElement>('[aria-label="ย่อเพลงลง"]')?.click();
    await new Promise((resolve) => setTimeout(resolve, 100));
    document.querySelector<HTMLElement>("[data-unfold]")?.click();
  });
  await page.waitForTimeout(600);
  const way = (await seen()) as number[];
  // Down, then back up, and it never jumps ahead of where it was.
  const far = way.indexOf(Math.max(...way));
  expect(way[far]).toBeLessThan(700);
  expect(way.slice(far).every((y, i, rest) => i === 0 || y <= (rest[i - 1] ?? 0))).toBe(true);
  expect(way.at(-1)).toBe(0);
});

/** A finger on the song that goes to each `y` below where it began, `ms` after the one before; timed in the page, not over the wire. */
const swipe = (page: Page, way: Array<[y: number, ms: number]>) =>
  page.getByTestId("now-title").evaluate(async (el, moves) => {
    const { left, top } = el.getBoundingClientRect();
    const send = (type: string, y: number) =>
      el.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          isPrimary: true,
          pointerId: 7,
          clientX: left + 40,
          clientY: top + 10 + y,
        }),
      );
    send("pointerdown", 0);
    for (const [y, ms] of moves) {
      await new Promise((resolve) => setTimeout(resolve, ms));
      send("pointermove", y);
    }
    send("pointerup", moves.at(-1)?.[0] ?? 0);
  }, way);

test("how a finger lets go decides, not how far it once was (#208)", async ({ page }) => {
  // Far down, then quickly back up a little.
  await swipe(page, [
    [60, 30],
    [120, 30],
    [180, 30],
    [180, 150],
    [160, 5],
    [130, 5],
  ]);
  await page.waitForTimeout(600);
  await expect(player(page)).not.toHaveAttribute("inert");
  expect(await topOf(page)).toBe(0);
  // Quickly down, though not far.
  await swipe(page, [
    [20, 10],
    [50, 10],
  ]);
  await expect(player(page)).toHaveCount(0);
});
