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
  artworkUrl: `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><title>${title}</title><rect width="8" height="8" fill="teal"/></svg>`)}`,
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
    const stop = (e: Event) => {
      const el = e.target as Element;
      if (!el.matches('[data-testid="phone-player"]')) return;
      removeEventListener("transitionrun", stop, true);
      for (const a of el.getAnimations()) {
        a.pause();
        a.currentTime = at;
      }
    };
    addEventListener("transitionrun", stop, true);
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

test("the first song brings the player up from below, and a page that loads with one just has it (#208)", async ({
  page,
}) => {
  await page.goto(`/guilds/${QUIET}`);
  await expect(page.locator("main").getByRole("heading", { name: "ยังไม่มีเพลงเล่น" })).toBeVisible();
  // Its code is here: the first look at a song would wait for it.
  await publish("Racing", [], QUIET);
  await expect(player(page)).toBeVisible();
  await publish(null, [], QUIET);
  await expect(player(page)).toHaveCount(0);

  const seen = await tops(page);
  await publish("Lemon", [], QUIET);
  await expect(player(page)).toBeVisible();
  await page.waitForTimeout(600);
  const way = ((await seen()) as Array<number | null>).filter((top) => top !== null);
  expect(way[0]).toBeGreaterThan(200);
  expect(way.at(-1)).toBe(0);
  await expect(bar(page)).toHaveCount(0);

  await page.addInitScript(() => {
    const all: number[] = [];
    (window as unknown as { __tops: number[] }).__tops = all;
    const look = () => {
      const el = document.querySelector('[data-testid="phone-player"]');
      if (el) all.push(Math.round(el.getBoundingClientRect().top));
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  await page.reload();
  await expect(page.getByTestId("now-title")).toHaveText("Lemon");
  await page.waitForTimeout(500);
  expect(new Set(await page.evaluate(() => (window as unknown as { __tops: number[] }).__tops))).toEqual(new Set([0]));
});

test("when the music ends the player goes down out of the way, and the page is there at once (#208)", async ({
  page,
}) => {
  await onSearch(page);
  await unfold(page).click();
  await expect(bar(page)).toHaveCount(0);
  const seen = await watch(page, () => {
    const el = document.querySelector<HTMLElement>('[data-testid="phone-player"]');
    return [
      el ? Math.round(el.getBoundingClientRect().top) : null,
      // In the way: of a finger, and of what clears the bar.
      el ? !el.closest("[inert]") : false,
      document.querySelector("main")?.hasAttribute("inert"),
      document.querySelector("[data-playing-bar]") !== null,
    ] as const;
  });
  await publish(null);
  await expect(player(page)).toHaveCount(0);
  const way = await seen();
  const leaving = way.filter(([top]) => top !== null && top > 0);
  expect(leaving.length).toBeGreaterThan(2);
  expect(leaving.some(([, blocks, inert, docked]) => blocks || inert || docked)).toBe(false);
  await expect.poll(() => page.evaluate(() => document.activeElement?.localName)).toBe("main");
  // The next song is a bar here, not an open player; it comes up from the edge, and goes back down.
  await publish("Gurenge");
  await expect(bar(page)).toContainText("Gurenge");
  await expect(player(page)).toHaveCount(0);
  await expect.poll(async () => (await moving(page)).length).toBe(0);
  const low = await watch(page, () => {
    const el = document.querySelector('[data-testid="playing-bar"]');
    return el && Math.round(el.getBoundingClientRect().top);
  });
  await publish(null);
  await expect(bar(page)).toHaveCount(0);
  // A frame without it is seen, however fast the next song comes.
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await publish("Idol");
  await expect(bar(page)).toContainText("Idol");
  await page.waitForTimeout(500);
  const moves = (await low()) as Array<number | null>;
  const rest = moves[0] as number;
  expect(moves.at(-1)).toBe(rest);
  const gone = moves.indexOf(null);
  expect(moves.slice(0, gone).some((top) => top !== null && top > rest)).toBe(true);
  expect(moves[gone + 1]).toBeGreaterThan(rest);
});

test("folded in the timeline, the music that ends takes only the bar: no player comes over the page (#208)", async ({
  page,
}) => {
  await page.evaluate(() => localStorage.setItem("narze.phoneMode", "timeline"));
  await page.reload();
  await expect(player(page)).toHaveAttribute("data-face", "timeline");
  await onSearch(page);
  const seen = await tops(page);
  await publish(null);
  await expect(bar(page)).toHaveCount(0);
  expect(await seen()).toEqual([null]);
});

test("folded on its server's page and then turned wide: that page, with one set of controls (#208)", async ({
  page,
}) => {
  await fold(page).click();
  await expect(player(page)).toHaveCount(0);
  await expect(page).toHaveURL("/");
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page).toHaveURL(`/guilds/${HERE}`);
  await expect(page.getByTestId("now-title")).toHaveText("Lemon");
  await expect(bar(page)).toHaveCount(0);
  await expect(page.getByTestId("seek")).toHaveCount(1);
});

test("another server picked with the Queue up keeps it up, with nothing of the last one under the new name (#207)", async ({
  page,
}) => {
  await pullUp(page).click();
  await expect(queue(page).getByTestId("queue-row")).toHaveCount(2);
  await page.route(`**/api/guilds/${THERE}/player`, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 400));
    await route.fallback();
  });
  await player(page)
    .getByRole("button", { name: /Pocket Room/ })
    .click();
  const servers = page.getByRole("dialog", { name: "เปลี่ยนเซิร์ฟเวอร์" });
  await page.waitForTimeout(400);
  const seen = await watch(page, () => {
    const el = document.querySelector('[data-testid="phone-player"]');
    return {
      name: el?.querySelector("[data-player-head] b")?.textContent,
      songs: [...(el?.querySelectorAll('[data-testid="queue-row"] b, [data-testid="now-title"]') ?? [])]
        .map((b) => b.textContent)
        .join(),
      up: el?.querySelector('[data-testid="phone-queue"]')?.getAttribute("data-up"),
      closing: document.querySelector("dialog:not([open])") !== null,
    };
  });
  await servers.getByRole("button", { name: /Game Night/ }).click();
  await expect(queue(page).getByTestId("queue-row")).toHaveCount(2);
  await expect(page).toHaveURL(`/guilds/${THERE}`);
  await expect(queue(page)).toContainText("Racing");
  await page.waitForTimeout(500);
  const way = await seen();
  // The player and its Queue were there in every frame, each name with its own songs, or none yet.
  expect([...new Set(way.map(({ name, songs, up }) => [name, songs, up].join(" | ")))]).toEqual([
    "Pocket Room | Lemon,Idol,Yoru | true",
    "Game Night |  | true",
    "Game Night | Gurenge,Racing,Pretender | true",
  ]);
  // The sheet of servers went down as any other.
  expect(way.some(({ closing }) => closing)).toBe(true);
  await expect(servers).toHaveCount(0);
  expect(await page.evaluate(() => document.activeElement?.closest("[data-player-head]") !== null)).toBe(true);

  // One where nothing plays has no player to keep.
  await player(page)
    .getByRole("button", { name: /Game Night/ })
    .click();
  await servers.getByRole("button", { name: /Reading Room/ }).click();
  await expect(player(page)).toHaveCount(0);
  await expect(page.locator("main").getByRole("heading", { name: "ยังไม่มีเพลงเล่น" })).toBeVisible();
});

/** Another mode, by the name the picker gives it. */
async function choose(page: Page, name: RegExp): Promise<void> {
  await page.getByRole("button", { name: "เลือกโหมด" }).click();
  const picker = page.getByRole("dialog", { name: "เลือกโหมด" });
  await picker.getByRole("button", { name }).click();
  await expect(picker).toHaveCount(0);
}

/** What a script moves in every frame, by its class. */
const played = (page: Page) =>
  watch(page, () =>
    document.getAnimations().flatMap((a) => {
      const el = (a.effect as KeyframeEffect | null)?.target;
      return a.constructor === Animation && a.playState === "running" && el ? [el.className || el.localName] : [];
    }),
  );

test("the next song comes over the last one in the bar, once, and a page that loads plays nothing (#208)", async ({
  page,
}) => {
  await onSearch(page);
  await expect(page).toHaveURL("/search");
  await page.addInitScript(() => {
    const all: string[] = [];
    (window as unknown as { __played: string[] }).__played = all;
    const look = () => {
      for (const a of document.getAnimations()) {
        const el = (a.effect as KeyframeEffect | null)?.target;
        // A heart that learns it is liked may take its colour.
        const colour = a instanceof CSSTransition && !["opacity", "transform"].includes(a.transitionProperty);
        if (el?.closest("[data-playing-bar]") && !colour) all.push(el.className);
      }
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.reload();
    await expect(bar(page)).toContainText("Lemon");
    await page.waitForTimeout(600);
    expect(await page.evaluate(() => (window as unknown as { __played: string[] }).__played)).toEqual([]);
  }

  const next = await played(page);
  await publish("Gurenge");
  await expect(bar(page)).toContainText("Gurenge");
  await page.waitForTimeout(600);
  expect((await next()).flat()).toContain("tx");
  await expect(bar(page).locator("img")).toHaveCount(2);
  await expect(bar(page).locator("img").last()).toHaveCSS("opacity", "1");
  // The same song again, paused or with another Queue, is not a new one.
  const same = await played(page);
  await publish("Gurenge", ["Idol"]);
  await page.waitForTimeout(400);
  expect((await same()).flat()).toEqual([]);
  await publish("Idol");
  await expect(bar(page)).toContainText("Idol");
  await page.waitForTimeout(600);
  expect(await bar(page).locator("img").count()).toBeLessThanOrEqual(2);
});

test("a mode is marked at the press, and the mark goes back when it does not load (#208)", async ({ page }) => {
  let give = () => {};
  const asked = new Promise<void>((resolve) => {
    give = resolve;
  });
  await page.route("**/_next/static/**/*.js*", async (route) => {
    await asked;
    await route.abort();
  });
  await page.getByRole("button", { name: "เลือกโหมด" }).click();
  const picker = page.getByRole("dialog", { name: "เลือกโหมด" });
  await picker.getByRole("button", { name: /เส้นเวลา/ }).click();
  const marked = picker.locator("[aria-current]");
  await expect(marked).toHaveText(/เส้นเวลา/);
  await expect(player(page)).toHaveAttribute("data-face", "sheet");
  give();
  await expect(picker.getByRole("alert")).toBeVisible();
  await expect(marked).toHaveText(/แผ่นเลื่อน/);
});

test("in the timeline the next songs move up from where they were, and now stays where it is (#208)", async ({
  page,
}) => {
  await publish("Lemon", ["Idol", "Yoru", "Racing"]);
  await choose(page, /เส้นเวลา/);
  const rows = page.getByTestId("timeline-next");
  await expect(rows).toHaveCount(3);
  const place = (text: string) =>
    rows.filter({ hasText: text }).evaluate((el) => Math.round(el.getBoundingClientRect().top));
  await expect.poll(async () => (await moving(page)).length).toBe(0);
  const was = await place("Yoru");
  const look = () =>
    watch(page, () => {
      const top = (el: Element | null | undefined) => el && Math.round(el.getBoundingClientRect().top);
      const all = [...document.querySelectorAll('[data-testid="timeline-next"]')];
      return [
        top(document.querySelector('[data-own-scroll] [aria-current="true"]')),
        top(all.find((el) => el.textContent?.includes("Yoru"))),
        all.length,
      ];
    });
  const seen = await look();
  await publish("Idol", ["Yoru", "Racing"]);
  await expect(rows).toHaveCount(2);
  await page.waitForTimeout(500);
  const way = await seen();
  expect(new Set(way.map(([now]) => now)).size).toBe(1);
  const tops = way.filter(([, , count]) => count === 2).map(([, top]) => top as number);
  // The first frame after it is still where it was, and it gets there on its own.
  expect(tops[0]).toBeGreaterThan(was - 40);
  expect(tops.at(-1)).toBeLessThan(was - 50);

  await page.emulateMedia({ reducedMotion: "reduce" });
  const still = await look();
  await publish("Yoru", ["Racing"]);
  await expect(rows).toHaveCount(1);
  await page.waitForTimeout(300);
  expect((await still()).length).toBeLessThanOrEqual(2);
});

test("over a keyboard the field moves once, and what made room for it is back afterwards (#208)", async ({ page }) => {
  await choose(page, /ค้นหานำ/);
  const field = page.getByRole("searchbox");
  await expect(field).toBeVisible();
  const box = () => field.evaluate((el) => Math.round(el.getBoundingClientRect().top));
  const rest = await box();
  /** Says that the keyboard is `height` high, three times over as a browser does, and counts what is written. */
  const keyboard = (height: number) =>
    page.evaluate(async (covered) => {
      const view = window.visualViewport as VisualViewport;
      let writes = 0;
      const face = document.querySelector("[data-own-scroll]")?.parentElement as Element;
      const watcher = new MutationObserver((all) => {
        writes += all.length;
      });
      watcher.observe(face, { attributes: true });
      Object.defineProperty(view, "height", { configurable: true, get: () => innerHeight - covered });
      view.dispatchEvent(new Event("resize"));
      const top = document.querySelector('input[type="search"]')?.getBoundingClientRect().top;
      await Promise.resolve();
      const once = writes;
      view.dispatchEvent(new Event("scroll"));
      view.dispatchEvent(new Event("scroll"));
      await Promise.resolve();
      return { top: Math.round(top ?? 0), again: writes - once };
    }, height);
  const song = page.getByTestId("now-title");
  expect(await keyboard(300)).toEqual({ top: rest, again: 0 });
  await expect(song).toBeHidden();
  await expect.poll(box).toBe(rest - 300);
  expect(await keyboard(0)).toEqual({ top: rest - 300, again: 0 });
  await expect(song).toBeVisible();
  await expect.poll(box).toBe(rest);
});
