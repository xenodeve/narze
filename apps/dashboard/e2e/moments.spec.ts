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

/** The shared moments of DESIGN.md §7 (#208): where each ends, that it can be cut short, and that it is never played again. */
const GUILD = "954000000000000001";
const VOICE = "96";
const mei = { id: "499600000000000001", username: "mei", globalName: "Mei" };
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
  requester: { id: mei.id, name: "Mei", avatarUrl: null },
  ...over,
});

let now: PlayerState;
/** The Bot's side: the change, the key, then the event. */
async function tell(over: Partial<PlayerState> = {}): Promise<void> {
  now = { ...now, syncedAt: Date.now(), ...over, revision: ++revision };
  await redis.set(RedisKeys.playerState(GUILD), JSON.stringify(now));
  const event: GuildEvent = {
    type: GuildEventTypes.playerState,
    guildId: GUILD,
    revision,
    sequence: revision,
    ts: Date.now(),
    data: now,
  };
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
  addEventListener("animationstart", (e) => window.__started.push([e.animationName, nameOf(e.target)]), true);
}`;
const started = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __started: [string, string][] };
    return w.__started.splice(0).filter(([what]) => !["bar", "shimmer"].includes(what));
  });

test.beforeAll(async () => {
  await redis.sadd(RedisKeys.botGuilds, GUILD);
  await redis.hset(RedisKeys.voiceStates(GUILD), mei.id, VOICE);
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
  now = {
    guildId: GUILD,
    current: track("Lemon"),
    positionMs: 100_000,
    syncedAt: Date.now(),
    paused: true,
    volume: 15,
    loop: "off",
    twentyFourSeven: false,
    queue: [],
    revision: 0,
    epoch: `moments-e2e-${Date.now()}`,
    lastSeekAt: null,
    voiceChannelId: VOICE,
  };
  await tell();
  await page.addInitScript(RECORD);
  await setFakeDiscordUser(mei, [{ id: GUILD, name: "Quiet Room", icon: null, owner: true }]);
  await signInThroughPopup(page, "Mei");
});

test.afterAll(async () => {
  await redis.srem(RedisKeys.botGuilds, GUILD);
  await redis.del(RedisKeys.playerState(GUILD), RedisKeys.voiceStates(GUILD));
  await Promise.all([bot.quit(), redis.quit()]);
});

const open = async (page: Page) => {
  await page.goto(`/guilds/${GUILD}`);
  await expect(page.getByTestId("now-title")).toHaveText(now.current?.title ?? "");
};

test("the glow keeps the old song's colour until the new one's is known, and is never another", async ({ page }) => {
  const picture = (inside: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#1d1f24"/>${inside}</svg>`;
  const pictures: Record<string, string> = {
    // Most of it is dark: an average would be grey.
    "/orange": picture('<circle cx="32" cy="32" r="14" fill="#e0a458"/>'),
    "/blue": picture('<circle cx="32" cy="32" r="14" fill="#3f8fe0"/>'),
    "/grey": picture('<circle cx="32" cy="32" r="14" fill="#dddddd"/>'),
  };
  let slow = 0;
  await page.route("https://art.test/**", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, slow));
    await route
      .fulfill({
        body: pictures[new URL(route.request().url()).pathname],
        contentType: "image/svg+xml",
        headers: { "access-control-allow-origin": "*" },
      })
      .catch(() => {});
  });
  await tell({ current: track("Lemon", { artworkUrl: "https://art.test/orange" }) });
  await open(page);
  const stage = page.locator('[data-layout="sheet"][data-playing]').filter({ has: page.getByTestId("now-title") });
  const mood = () => stage.evaluate((el) => (el as HTMLElement).style.getPropertyValue("--mood"));
  const parts = async () => (await mood()).match(/\d+/g)?.map(Number) ?? [];
  await expect.poll(async () => (await parts())[0]).toBeGreaterThan(200);
  const orange = await mood();

  const seen = await stage.evaluateHandle((el) => {
    const all: string[] = [];
    new MutationObserver(() => all.push((el as HTMLElement).style.getPropertyValue("--mood"))).observe(el, {
      attributeFilter: ["style"],
    });
    return all;
  });
  slow = 600;
  await tell({ current: track("Idol", { artworkUrl: "https://art.test/blue" }) });
  await expect(page.getByTestId("now-title")).toHaveText("Idol");
  expect(await mood()).toBe(orange);
  await expect.poll(async () => (await parts())[2]).toBeGreaterThan(200);
  expect(new Set(await seen.jsonValue()).size).toBe(1);

  // No colour in it, so none that is not there: every part about the same.
  await tell({ current: track("Gurenge", { artworkUrl: "https://art.test/grey" }) });
  await expect.poll(mood).toBe("#8a8a96");
});

/** What the page shows as the time in every frame, until the returned function is called. */
async function times(page: Page): Promise<() => Promise<string[]>> {
  await page.evaluate(() => {
    const w = window as unknown as { __times: string[] | null };
    const all: string[] = [];
    w.__times = all;
    const look = () => {
      if (w.__times !== all) return;
      all.push(document.querySelector('[data-testid="elapsed"]')?.textContent ?? "");
      requestAnimationFrame(look);
    };
    look();
  });
  return () =>
    page.evaluate(() => {
      const w = window as unknown as { __times: string[] | null };
      const all = w.__times ?? [];
      w.__times = null;
      return [...new Set(all)];
    });
}

/** Drags the song from where it is to `part` of its length, and lets go. */
async function dragTo(page: Page, part: number): Promise<void> {
  const box = await page.getByTestId("seek").boundingBox();
  if (!box) throw new Error("no seek bar");
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * part, y, { steps: 5 });
  await page.mouse.up();
}

for (const paused of [true, false])
  test(`a seek that is let go stays there until the song is there, ${paused ? "paused" : "playing"}`, async ({
    page,
  }) => {
    await tell({ paused, positionMs: 100_000 });
    await open(page);
    answer = async (command) => {
      await new Promise((resolve) => setTimeout(resolve, 500));
      if (command.action === "seek") await tell({ positionMs: command.positionMs, lastSeekAt: Date.now() });
      return { ok: true };
    };
    await dragTo(page, 0.2);
    const stop = await times(page);
    await expect.poll(() => commands.length).toBe(1);
    await page.waitForTimeout(900);
    const shown = await stop();
    const [command] = commands;
    const to = command?.action === "seek" ? command.positionMs / 1000 : 0;
    expect(to).toBeLessThan(60);
    // The new place, and at most the second after it once the song plays on from there.
    const allowed = [to, to + 1].map((s) => `0:${String(s).padStart(2, "0")}`);
    expect(shown.filter((time) => !allowed.includes(time))).toEqual([]);
  });

test("a refused seek goes back to where the song is", async ({ page }) => {
  await open(page);
  answer = async () => {
    await new Promise((resolve) => setTimeout(resolve, 300));
    return { ok: false, error: "failed" };
  };
  await dragTo(page, 0.49);
  await expect(page.getByTestId("elapsed")).toHaveText(/^1:3[78]$/);
  await expect(page.getByTestId("control-message")).toBeVisible();
  // By less than 5 s, which the clock would otherwise keep.
  await expect(page.getByTestId("elapsed")).toHaveText("1:40");
  await expect(page.getByTestId("seek")).toHaveValue("100000");
});

test("an arrow key moves the song, however long it is held", async ({ page }) => {
  await tell({ paused: false, positionMs: 30_000 });
  await open(page);
  await page.getByTestId("seek").focus();
  const before = Number(await page.getByTestId("seek").inputValue());
  for (let i = 0; i < 5; i++) await page.keyboard.down("ArrowRight");
  await page.waitForTimeout(100);
  await page.keyboard.up("ArrowRight");
  await expect.poll(() => commands.length).toBe(1);
  const [command] = commands;
  expect(command?.action === "seek" ? command.positionMs : 0).toBeGreaterThanOrEqual(before + 5000);
});

test("two seeks close together: the song goes on from the second, and stays there while paused (#208)", async ({
  page,
}) => {
  await tell({ paused: true, positionMs: 100_000 });
  await open(page);
  // The Bot stamps both within what the page takes for one seek.
  const at = Date.now();
  let count = 0;
  answer = async (command) => {
    if (command.action === "seek") await tell({ positionMs: command.positionMs, lastSeekAt: at + 100 * count++ });
    return { ok: true };
  };
  await page.getByTestId("seek").focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => commands.length).toBe(1);
  await page.waitForTimeout(150);
  await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("elapsed")).toHaveText("1:42");
  // Past every hold.
  await page.waitForTimeout(5500);
  await expect(page.getByTestId("elapsed")).toHaveText("1:42");
});

test("one press to add is one message, whose words change; after its undo it still leaves by itself", async ({
  page,
}) => {
  await open(page);
  const field = page.getByTestId("queue-column").getByRole("searchbox");
  await field.fill("idol");
  let release = () => {};
  const asked = new Promise<void>((resolve) => {
    release = resolve;
  });
  answer = async (command) => {
    if (command.action === "play") await asked;
    return command.action === "play" ? { ok: true, undo: "u1", place: 1 } : { ok: true };
  };
  await page.getByRole("button", { name: "เพิ่ม Idol ต่อคิว" }).first().click();
  const pill = page.locator('[role="status"][aria-live] > p');
  await expect(pill).toHaveText("กำลังเพิ่ม Idol");
  await pill.evaluate((el) => el.setAttribute("data-first", ""));
  release();
  await expect(pill).toHaveText(/เพิ่มแล้ว อยู่ลำดับที่ 1/);
  await expect(pill).toHaveCount(1);
  await expect(pill).toHaveAttribute("data-first", "");
  // The pointer stays where the button was: a button that is gone holds nothing.
  await pill.getByRole("button", { name: "เลิกทำ" }).click();
  await expect(pill).toHaveText("เอา Idol ออกแล้ว");
  await expect(pill).toHaveAttribute("data-first", "");
  await expect(pill).toHaveCount(0, { timeout: 4500 });
});

test("a message on its way out takes no press: its undo is about the press before (#191)", async ({ page }) => {
  await open(page);
  await page.getByTestId("queue-column").getByRole("searchbox").fill("idol");
  answer = async (command) => (command.action === "play" ? { ok: true, undo: "u1", place: 1 } : { ok: true });
  const add = page.getByRole("button", { name: "เพิ่ม Idol ต่อคิว" }).first();
  await add.click();
  const region = page.locator('[role="status"][aria-live]', { has: page.locator("p") });
  await expect(region.getByRole("button", { name: "เลิกทำ" })).toBeVisible();
  // The leaving one is there for 0.16 s: looked at from inside, at every change.
  await region.evaluate((el) => {
    const old = el.querySelector("p");
    const seen: boolean[] = [];
    (window as unknown as { __left: boolean[] }).__left = seen;
    new MutationObserver(() => {
      if (old?.isConnected && el.querySelectorAll("p").length > 1) seen.push(old.inert);
    }).observe(el, { childList: true, subtree: true, attributes: true });
  });
  await add.click();
  await expect(region.locator("p")).toHaveCount(1);
  const left = await page.evaluate(() => (window as unknown as { __left: boolean[] }).__left);
  expect(left.length).toBeGreaterThan(0);
  expect(left).not.toContain(false);
});

test("a song that goes in the Queue turns its plus into a tick, and its line fades once, not at every new place", async ({
  page,
}) => {
  await open(page);
  await page.getByTestId("queue-column").getByRole("searchbox").fill("idol");
  const row = page.getByTestId("song-row").filter({ has: page.getByRole("button", { name: "เพิ่ม Idol ต่อคิว" }) });
  const icons = row.first().getByRole("button", { name: "เพิ่ม Idol ต่อคิว" }).locator("svg");
  await expect(icons).toHaveCount(2);
  await expect(icons.last()).toHaveCSS("opacity", "0");
  const [title, artist] = await row.first().locator(".tx > *").allTextContents();
  const idol = track("Idol", { title, author: artist });
  await started(page);
  await tell({ queue: [track("Gurenge"), idol] });
  await expect(row.first()).toContainText("ลำดับที่ 2");
  await expect(icons.last()).toHaveCSS("opacity", "1");
  await expect(icons.first()).toHaveCSS("opacity", "0");
  expect((await started(page)).filter(([what, where]) => what === "script" && where === "small")).toHaveLength(1);
  await tell({ queue: [idol] });
  await expect(row.first()).toContainText("ลำดับที่ 1");
  expect((await started(page)).filter(([what, where]) => what === "script" && where === "small")).toEqual([]);
});

test("pause pressed twice at once ends on the right icon", async ({ page }) => {
  await open(page);
  const button = page.getByTestId("toggle-pause").first();
  const icons = button.locator("svg");
  await expect(icons).toHaveCount(2);
  await expect(icons.last()).toHaveCSS("opacity", "1");
  await button.click();
  await button.click({ delay: 20 });
  await expect(button).toHaveAccessibleName("เล่นต่อ");
  await expect(icons.last()).toHaveCSS("opacity", "1");
  await expect(icons.first()).toHaveCSS("opacity", "0");
  await button.click();
  await expect(icons.first()).toHaveCSS("opacity", "1");
  await expect(icons.last()).toHaveCSS("opacity", "0");
});

test("the song's words change together, once per song; nothing else that happens plays them again", async ({
  page,
}) => {
  await open(page);
  const words = page.getByTestId("now-title").locator("..");
  await words.evaluate((el) => el.setAttribute("data-testid", "words"));
  // What a page load plays has ended: the Bot's face in the menu, the glow.
  await expect.poll(() => moving(page)).toEqual([]);
  await started(page);

  // Someone else's news, and the same song again.
  await tell({ volume: 40 });
  await expect(page.getByTestId("volume")).toHaveValue("40");
  await tell({ current: track("Lemon"), twentyFourSeven: true });
  await page.waitForTimeout(200);
  expect(await started(page)).toEqual([]);

  await tell({ current: track("Idol") });
  await expect(page.getByTestId("now-title")).toHaveText("Idol");
  expect((await started(page)).filter(([, where]) => where === "words")).toEqual([["script", "words"]]);
  // The same three lines, faded as one, and nothing left on them.
  await expect(words).toContainText("Idol Artist");
  await expect.poll(async () => (await moving(page)).filter(([what]) => what === "script")).toEqual([]);
  await expect(words).toHaveCSS("filter", "none");

  await page.reload();
  await expect(page.getByTestId("now-title")).toHaveText("Idol");
  // What a skeleton stood for fades in as one box (`_ctl`); the words have no motion of their own.
  const played = (await started(page)).filter(([, where]) => !where.endsWith("_ctl"));
  expect(played.filter(([what]) => what === "script" || what === "swap")).toEqual([]);
});

test("with less motion asked for, the next song is simply there", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await started(page);
  await tell({ current: track("Idol"), paused: false, loop: "track" });
  await expect(page.getByTestId("now-title")).toHaveText("Idol");
  expect(await moving(page)).toEqual([]);
  expect(await started(page)).toEqual([]);
  await expect(page.getByTestId("toggle-pause").first().locator("svg").first()).toHaveCSS("opacity", "1");
});
