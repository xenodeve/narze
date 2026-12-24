import { setFakeDiscordUser } from "@narze/fake-discord";
import {
  Channels,
  type CommandResult,
  DEFAULT_REDIS_URL,
  type GuildEvent,
  GuildEventTypes,
  type PlayerCommand,
  PlayerCommandSchema,
  type PlayerState,
  RedisKeys,
  type Track,
} from "@narze/shared";
import { expect, type Page, test } from "@playwright/test";
import Redis from "ioredis";
import { moving, signInThroughPopup } from "./support";

/** The moments of a wide screen in DESIGN.md §7 (#208): the song page, its Queue and the left menu. */
const GUILD = "954100000000000001";
const OTHER = "954100000000000002";
const VOICE = "97";
const dao = { id: "499700000000000001", username: "dao", globalName: "Dao" };
const url = process.env.REDIS_URL ?? DEFAULT_REDIS_URL;
const redis = new Redis(url);
const bot = new Redis(url);
const commands: PlayerCommand["command"][] = [];
let answer: (command: PlayerCommand["command"]) => Promise<Omit<CommandResult, "id">>;
let revision = 0;

const track = (title: string, over: Partial<Track> = {}): Track => ({
  uri: `https://music.youtube.com/watch?v=${title.toLowerCase()}`,
  source: "youtubemusic",
  title,
  author: `${title} Artist`,
  durationMs: 200_000,
  artworkUrl: null,
  requester: { id: dao.id, name: "Dao", avatarUrl: null },
  ...over,
});

const states: Record<string, PlayerState> = {};
/** The Bot's side: the change, the key, then the event. */
async function tell(over: Partial<PlayerState> = {}, guildId = GUILD): Promise<void> {
  const state = { ...(states[guildId] as PlayerState), syncedAt: Date.now(), ...over, guildId, revision: ++revision };
  states[guildId] = state;
  await redis.set(RedisKeys.playerState(guildId), JSON.stringify(state));
  await send(GuildEventTypes.playerState, state, guildId);
}
async function send(type: GuildEvent["type"], data: unknown, guildId = GUILD): Promise<void> {
  const event = { type, guildId, revision, sequence: revision, ts: Date.now(), data } as GuildEvent;
  await redis.publish(Channels.guildEvents, JSON.stringify(event));
}

/** Every motion that starts from here on, as [animation or property, the element's test id or class]. */
const RECORD = `
window.__started = [];
{
  const nameOf = (el) => el.getAttribute?.("data-testid") ?? el.getAttribute?.("class") ?? el.localName;
  const animate = Element.prototype.animate;
  Element.prototype.animate = function (...args) { window.__started.push(["script", nameOf(this)]); return animate.apply(this, args); };
  addEventListener("transitionrun", (e) => window.__started.push([e.propertyName, nameOf(e.target)]), true);
  addEventListener("animationstart", (e) => window.__started.push([e.animationName.replace(/^.*_/, ""), nameOf(e.target)]), true);
}`;
const started = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __started: [string, string][] };
    return w.__started.splice(0).filter(([what]) => !["bar", "shimmer"].includes(what));
  });

/** How many of them there have been, asked again and again: a box is visible a frame before its motion is told. */
const counting = (page: Page, which: (what: string, where: string) => boolean) => {
  let count = 0;
  return async () => {
    count += (await started(page)).filter(([what, where]) => which(what, where)).length;
    return count;
  };
};

test.beforeAll(async () => {
  await redis.sadd(RedisKeys.botGuilds, GUILD, OTHER);
  for (const id of [GUILD, OTHER]) await redis.hset(RedisKeys.voiceStates(id), dao.id, VOICE);
  await bot.subscribe(Channels.botCommands);
  bot.on("message", async (_channel, raw) => {
    const { id, guildId, command } = PlayerCommandSchema.parse(JSON.parse(raw));
    if (guildId !== GUILD) return;
    commands.push(command);
    await redis.publish(Channels.botCommandResults, JSON.stringify({ id, ...(await answer(command)) }));
  });
});

test.beforeEach(async ({ page }) => {
  commands.length = 0;
  answer = async () => ({ ok: true });
  for (const [id, song] of [
    [GUILD, "Lemon"],
    [OTHER, "Idol"],
  ] as const) {
    states[id] = {
      guildId: id,
      current: track(song),
      positionMs: 100_000,
      syncedAt: Date.now(),
      paused: true,
      volume: 15,
      loop: "off",
      twentyFourSeven: false,
      queue: ["Gurenge", "Pretender", "Kaikai"].map((title) => track(title)),
      revision: 0,
      epoch: `desktop-motion-e2e-${Date.now()}`,
      lastSeekAt: null,
      voiceChannelId: VOICE,
    };
    await tell({}, id);
  }
  await page.addInitScript(RECORD);
  await setFakeDiscordUser(dao, [
    { id: GUILD, name: "Quiet Room", icon: null, owner: true },
    { id: OTHER, name: "Loud Room", icon: null, owner: true },
  ]);
  await signInThroughPopup(page, "Dao");
});

test.afterAll(async () => {
  await redis.srem(RedisKeys.botGuilds, GUILD, OTHER);
  await redis.del(...[GUILD, OTHER].flatMap((id) => [RedisKeys.playerState(id), RedisKeys.voiceStates(id)]));
  await Promise.all([bot.quit(), redis.quit()]);
});

const open = async (page: Page, path = `/guilds/${GUILD}`) => {
  await page.goto(path);
  await expect(page.getByTestId("queue-row").first()).toBeVisible();
};
const pick = (page: Page, name: string) =>
  page.getByRole("navigation", { name: "เซิร์ฟเวอร์ของคุณ" }).getByRole("button", { name }).click();

test("another server's song takes the stage at once; only a song that starts or ends has the stage's own entrance", async ({
  page,
}) => {
  await open(page);
  await started(page);
  await pick(page, "Loud Room");
  await expect(page.getByTestId("now-title")).toHaveText("Idol");
  await expect.poll(async () => (await moving(page)).filter(([what]) => /page|script/.test(what))).toEqual([]);
  // The page itself enters. What is on it stood there invisible for as long again.
  const seen = (await started(page)).map(([what]) => what);
  expect(seen).toContain("page");
  expect(seen).not.toContain("phase");

  // The resting stage is one box; a song's is two, the picture and the rest.
  const phases = counting(page, (what) => what === "phase");
  await tell({ current: null, queue: [] }, OTHER);
  await expect(page.getByRole("heading", { name: "ยังไม่มีเพลงเล่น" })).toBeVisible();
  await expect.poll(phases).toBe(1);
  await tell({ current: track("Lemon") }, OTHER);
  await expect(page.getByTestId("now-title")).toHaveText("Lemon");
  await expect.poll(phases).toBe(3);
});

test("the glow of another server's song is never of a third colour", async ({ page }) => {
  await page.route("https://art.test/**", async (route) => {
    const fill = route.request().url().endsWith("orange") ? "#e0a458" : "#3f8fe0";
    await new Promise((resolve) => setTimeout(resolve, 200));
    const body = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="${fill}"/></svg>`;
    const headers = { "access-control-allow-origin": "*" };
    await route.fulfill({ body, contentType: "image/svg+xml", headers }).catch(() => {});
  });
  await tell({ current: track("Lemon", { artworkUrl: "https://art.test/orange" }) });
  await tell({ current: track("Idol", { artworkUrl: "https://art.test/blue" }) }, OTHER);
  await open(page);
  const mood = () =>
    page.evaluate(() => document.querySelector<HTMLElement>("section[data-playing]")?.style.getPropertyValue("--mood"));
  await expect.poll(mood).toBe("rgb(224 164 88)");
  await page.evaluate(() => {
    const w = window as unknown as { __moods: Set<string> };
    w.__moods = new Set();
    const look = () => {
      for (const el of document.querySelectorAll<HTMLElement>("[data-playing]")) {
        w.__moods.add(el.style.getPropertyValue("--mood"));
      }
      requestAnimationFrame(look);
    };
    look();
  });
  await pick(page, "Loud Room");
  await expect.poll(mood).toBe("rgb(63 143 224)");
  const seen = await page.evaluate(() => [...(window as unknown as { __moods: Set<string> }).__moods]);
  expect(seen.sort()).toEqual(["rgb(224 164 88)", "rgb(63 143 224)", "transparent"]);
});

test("hiding the Queue lets the song glide to its new middle, and showing it back; a reload moves nothing", async ({
  page,
}) => {
  await open(page);
  const column = page.getByTestId("queue-column");
  const stage = page.locator("section[data-playing]");
  const left = async () => Math.round((await stage.boundingBox())?.x ?? 0);
  const beside = await left();
  await expect.poll(() => moving(page)).toEqual([]);
  await started(page);

  /** Presses the button; where the song was, and where it is two frames after. */
  const press = (name: string) =>
    page.evaluate(async (text) => {
      const button = [...document.querySelectorAll("button")].find((b) => b.textContent === text);
      const song = document.querySelector("section[data-playing]");
      const before = song?.getBoundingClientRect().left ?? 0;
      button?.click();
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return Math.abs((song?.getBoundingClientRect().left ?? 0) - before);
    }, name);
  expect(await press("ซ่อนคิว")).toBeLessThan(60);
  await expect(column).toBeHidden();
  await expect.poll(async () => (await moving(page)).length).toBe(0);
  await expect(stage).toHaveCSS("transform", "none");
  const alone = await left();
  expect(alone - beside).toBeGreaterThan(100);

  // Back and forth at once ends where it should.
  expect(await press("เปิดคิว")).toBeLessThan(60);
  await page.waitForTimeout(100);
  expect(await press("ซ่อนคิว")).toBeLessThan(60);
  await page.waitForTimeout(100);
  await press("เปิดคิว");
  expect((await started(page)).map(([, where]) => where)).toContain("queue-column");
  await expect.poll(async () => (await moving(page)).length).toBe(0);
  await expect(column).toHaveCSS("opacity", "1");
  expect(await left()).toBe(beside);

  await press("ซ่อนคิว");
  await page.reload();
  await expect(page.getByTestId("now-title")).toBeVisible();
  await expect(column).toBeHidden();
  // The words come after the skeleton with a fade; neither the song nor the Queue moves.
  expect((await started(page)).filter(([what, where]) => what === "script" && !where.endsWith("_ctl"))).toEqual([]);
});

const row = (page: Page, title: string) => page.getByTestId("queue-row").filter({ hasText: `${title} Artist` });

/** The rows are as they stay: each in the swipe that loads after them, and nothing moves. */
const settled = async (page: Page) => {
  await expect(page.locator(".swipe-row")).toHaveCount(3);
  await expect.poll(async () => (await moving(page)).length).toBe(0);
};

/** Where a row is and how much of it shows, in every frame from `act` until it has left the page or `ms` passed. */
const watch = (page: Page, title: string, act: () => Promise<unknown>, ms = 1200) =>
  Promise.all([
    page.evaluate(
      async ([name, time]) => {
        const all: { top: number; opacity: number; list: number }[] = [];
        const el = [...document.querySelectorAll<HTMLElement>('[data-testid="queue-row"]')].find((r) =>
          r.textContent?.includes(`${name} Artist`),
        );
        for (const end = performance.now() + Number(time); el?.isConnected && performance.now() < end; ) {
          all.push({
            top: el.getBoundingClientRect().top,
            opacity: Number(getComputedStyle(el).opacity),
            list: el.parentElement?.offsetHeight ?? 0,
          });
          await new Promise(requestAnimationFrame);
        }
        return all;
      },
      [title, ms] as const,
    ),
    act(),
  ]).then(([all]) => all);

test("a row that leaves the Queue fades in its place, and the others have it at once", async ({ page }) => {
  await open(page);
  await settled(page);
  const without = (title: string) =>
    tell({ queue: (states[GUILD] as PlayerState).queue.filter((t) => t.title !== title) });
  const gone = await watch(page, "Pretender", () => without("Pretender"));
  const from = gone.findIndex((f) => f.opacity < 1);
  // Never a height in between: that is a layout in every frame.
  expect(new Set(gone.slice(0, -1).map((f) => f.list)).size).toBeLessThanOrEqual(2);
  expect(Math.max(...gone.map((f) => Math.abs(f.top - (gone[0]?.top ?? 0))))).toBeLessThanOrEqual(2);
  expect(gone[from]?.list).toBeLessThan(gone[0]?.list ?? 0);
  await expect(page.getByTestId("queue-row")).toHaveCount(2);

  // The last one too, while the invitation comes in the same place.
  await without("Gurenge");
  await expect(page.getByTestId("queue-row")).toHaveCount(1);
  await page.waitForTimeout(500);
  const last = await watch(page, "Kaikai", () => without("Kaikai"));
  expect(Math.max(...last.map((f) => Math.abs(f.top - (last[0]?.top ?? 0))))).toBeLessThanOrEqual(2);
  await expect(page.getByTestId("empty-queue")).toBeVisible();
  await expect(page.getByTestId("queue-row")).toHaveCount(0);
});

test("a song that is played now goes up once; when that never happens its row comes back", async ({ page }) => {
  await open(page);
  await settled(page);
  const shown = await watch(page, "Pretender", async () => {
    await send(GuildEventTypes.queueJump, { fromIndex: 1 });
    await page.waitForTimeout(700);
    await tell({ current: track("Pretender"), queue: [track("Gurenge"), track("Kaikai")] });
  });
  const low = shown.findIndex((f) => f.opacity < 0.05);
  expect(low).toBeGreaterThan(0);
  expect(Math.max(...shown.slice(low).map((f) => f.opacity))).toBeLessThan(0.1);
  await expect(page.getByTestId("queue-row")).toHaveCount(2);

  const back = await watch(page, "Kaikai", () => send(GuildEventTypes.queueJump, { fromIndex: 1 }), 4000);
  const lowest = back.findIndex((f) => f.opacity < 0.05);
  expect(lowest).toBeGreaterThan(0);
  // By way of what is in between, not in one frame.
  expect(back.slice(lowest).filter((f) => f.opacity > 0.1 && f.opacity < 0.9).length).toBeGreaterThan(1);
  await expect(row(page, "Kaikai")).toHaveCSS("opacity", "1");
});

/** The part of a row that is held. */
const held = (page: Page, title: string) =>
  row(page, title).evaluate((el) => {
    const inside = el.firstElementChild as HTMLElement;
    return { top: inside.getBoundingClientRect().top, opacity: Number(getComputedStyle(inside).opacity) };
  });

test("a row that is dragged goes with the pointer and lands from there; one let go elsewhere goes home", async ({
  page,
}) => {
  await open(page);
  await settled(page);
  const grip = page.getByRole("button", { name: /^ย้าย Kaikai/ });
  const grab = async () => {
    const box = await grip.boundingBox();
    if (!box) throw new Error("no handle");
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    return { x, y };
  };
  const home = await held(page, "Kaikai");
  let at = await grab();
  await page.mouse.move(at.x, at.y - 100, { steps: 5 });
  const lifted = await held(page, "Kaikai");
  expect(Math.abs(lifted.top - (home.top - 100))).toBeLessThanOrEqual(2);
  expect(lifted.opacity).toBeCloseTo(0.45, 1);
  // The browser takes the pointer away.
  await grip.dispatchEvent("pointercancel", { pointerId: 1, isPrimary: true });
  await expect.poll(async () => (await held(page, "Kaikai")).top).toBe(home.top);
  await expect.poll(async () => (await held(page, "Kaikai")).opacity).toBe(1);
  await page.mouse.up();

  at = await grab();
  await page.mouse.move(at.x, at.y - 100, { steps: 5 });
  const first = await page.evaluate(async () => {
    const tops: number[] = [];
    const el = () =>
      [...document.querySelectorAll('[data-testid="queue-row"]')].find((r) => r.textContent?.includes("Kaikai"))
        ?.firstElementChild;
    const up = new Promise<void>((resolve) => addEventListener("pointerup", () => resolve(), { once: true }));
    (window as unknown as { __tops: Promise<number[]> }).__tops = up.then(async () => {
      for (let i = 0; i < 4; i++) {
        await new Promise(requestAnimationFrame);
        tops.push(el()?.getBoundingClientRect().top ?? 0);
      }
      return tops;
    });
    return el()?.getBoundingClientRect().top ?? 0;
  });
  await page.mouse.up();
  const tops = await page.evaluate(() => (window as unknown as { __tops: Promise<number[]> }).__tops);
  // It goes on from under the pointer, not from where the list has put it.
  expect(Math.max(...tops.map((top) => Math.abs(top - first)))).toBeLessThan(40);
  await expect(page.getByTestId("queue-row").locator("b")).toHaveText(["Gurenge", "Kaikai", "Pretender"]);
  await expect.poll(() => commands.map((c) => c.action)).toEqual(["move"]);
  await expect.poll(async () => (await held(page, "Kaikai")).top).toBe(home.top - 64);
  await expect(row(page, "Kaikai").locator("> *")).toHaveCSS("transform", "none");
});

test("a row that leaves while it is dragged leaves no other one dimmed", async ({ page }) => {
  await open(page);
  await settled(page);
  const box = await page.getByRole("button", { name: /^ย้าย Pretender/ }).boundingBox();
  if (!box) throw new Error("no handle");
  await page.mouse.move(box.x + 20, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + 20, box.y + 40, { steps: 3 });
  await expect(page.locator("[data-dragging]")).toHaveCount(1);
  await tell({ queue: [track("Gurenge"), track("Kaikai")] });
  await expect(page.getByTestId("queue-row")).toHaveCount(2);
  await expect(page.locator("[data-dragging]")).toHaveCount(0);
  await page.mouse.up();
  expect(commands).toEqual([]);
});

test("with less motion asked for, a dragged row stays and a removed one is gone", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await settled(page);
  const home = await held(page, "Kaikai");
  const box = await page.getByRole("button", { name: /^ย้าย Kaikai/ }).boundingBox();
  if (!box) throw new Error("no handle");
  await page.mouse.move(box.x + 20, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + 20, box.y - 80, { steps: 3 });
  const lifted = await held(page, "Kaikai");
  expect(lifted.top).toBe(home.top);
  expect(lifted.opacity).toBeCloseTo(0.45, 1);
  await page.mouse.up();
  await expect(page.getByTestId("queue-row").locator("b")).toHaveText(["Gurenge", "Kaikai", "Pretender"]);
  await started(page);
  await page.getByRole("button", { name: "ซ่อนคิว" }).click();
  await page.getByRole("button", { name: "เปิดคิว" }).click();
  expect((await started(page)).filter(([what]) => what === "script")).toEqual([]);
});

test("a swipe that is refused brings its row back", async ({ page }) => {
  await open(page);
  await settled(page);
  answer = async () => ({ ok: false, error: "stale" });
  // The row's own way without a finger: opened, then its button pressed.
  await row(page, "Pretender").locator(".swipe-row__toggle").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Delete");
  await expect.poll(() => commands.map((c) => c.action)).toEqual(["remove"]);
  await expect(page.getByTestId("queue-column").getByRole("alert")).toBeVisible();
  await expect.poll(async () => (await row(page, "Pretender").boundingBox())?.height).toBeGreaterThan(60);
  await expect(row(page, "Pretender").locator(".swipe-row")).toHaveCSS("opacity", "1");
});

test("what is found takes the Queue's place as one box, and more letters do not play it again", async ({ page }) => {
  await open(page);
  const field = page.getByTestId("queue-column").getByRole("searchbox");
  await expect.poll(() => moving(page)).toEqual([]);
  await started(page);
  await field.fill("idol");
  const found = page.getByRole("list", { name: "ผลค้นหา" });
  await expect(found).toBeVisible();
  const box = await found.evaluate((el) => el.getAttribute("class") ?? "");
  await expect.poll(counting(page, (what, where) => what === "opacity" && where === box)).toBe(1);

  await field.fill("idol yoasobi");
  await page.waitForTimeout(900);
  await expect(found).toBeVisible();
  expect((await started(page)).filter(([, where]) => where === box)).toEqual([]);

  await field.fill("");
  await expect(page.getByTestId("queue-row").first()).toBeVisible();
  await page.waitForTimeout(200);
  const back = await started(page);
  expect(back.filter(([what, where]) => what === "opacity" && where.includes("panel"))).toHaveLength(1);
  expect(back.filter(([, where]) => /queue-row|^hit|^tx/.test(where))).toEqual([]);
});

test("the foot of the left menu stands on the playing bar, and goes down when it leaves; not on a load", async ({
  page,
}) => {
  await open(page);
  await open(page, "/search");
  const menu = page.getByRole("navigation", { name: "เมนูหลัก" });
  const settings = menu.getByRole("link", { name: "ตั้งค่า", exact: true });
  const bottom = async () => {
    const box = await settings.boundingBox();
    return Math.round((box?.y ?? 0) + (box?.height ?? 0));
  };
  const bar = await page.getByTestId("playing-bar").boundingBox();
  await expect.poll(bottom).toBe(Math.round(bar?.y ?? 0) - 16);
  // The toasts' place has a glide of its own.
  const glides = async () =>
    (await started(page)).filter(([what, where]) => what === "translate" && !where.endsWith("_region"));
  expect(await glides()).toEqual([]);
  await menu.getByRole("link", { name: "เพลง", exact: true }).click();
  await expect(page.getByTestId("playing-bar")).toHaveCount(0);
  await expect.poll(bottom).toBe((page.viewportSize()?.height ?? 0) - 16);
  await expect.poll(async () => (await glides()).length).toBeGreaterThan(0);
});

test("a press on the menu is answered before the page is there, on a phone by the icon", async ({ page }) => {
  await open(page);
  const link = page.getByRole("navigation", { name: "เมนูหลัก" }).getByRole("link", { name: "ค้นหา" });
  const server = page.getByRole("navigation", { name: "เซิร์ฟเวอร์ของคุณ" }).getByRole("button", { name: "Loud Room" });
  const fill = (l: typeof link) => l.evaluate((el) => getComputedStyle(el).backgroundColor);
  for (const l of [link, server]) {
    await l.hover();
    await page.waitForTimeout(250);
    const hover = await fill(l);
    await page.mouse.down();
    await expect.poll(() => fill(l)).not.toBe(hover);
    await page.waitForTimeout(200);
    await expect(l).toHaveCSS("transform", "none");
    await page.mouse.move(5, 5);
    await page.mouse.up();
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/search");
  await link.hover();
  await page.mouse.down();
  await expect(link.locator(".ico")).toHaveCSS("scale", "0.88");
  await page.mouse.move(5, 5);
  await page.mouse.up();
  await expect(link.locator(".ico")).toHaveCSS("scale", /^(1|none)$/);
});

test("a refused command says why with a fade", async ({ page }) => {
  await open(page);
  await expect.poll(() => moving(page)).toEqual([]);
  answer = async () => ({ ok: false, error: "failed" });
  await started(page);
  await page.getByRole("button", { name: "ข้าม", exact: true }).click();
  const message = page.getByTestId("control-message");
  await expect(message).toBeVisible();
  await expect.poll(counting(page, (what, where) => what === "opacity" && where === "control-message")).toBe(1);
});
