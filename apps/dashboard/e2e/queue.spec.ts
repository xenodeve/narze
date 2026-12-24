import { setFakeDiscordUser } from "@narze/fake-discord";
import {
  Channels,
  DEFAULT_REDIS_URL,
  type GuildEvent,
  GuildEventTypes,
  type PlayerCommand,
  PlayerCommandSchema,
  type PlayerState,
  RedisKeys,
  type Track,
} from "@narze/shared";
import { moveTrack } from "@narze/shared/queue";
import { expect, type Page, test } from "@playwright/test";
import Redis from "ioredis";
import { signInThroughPopup } from "./support";

const GUILD = "934100000000000001";
const owner = { id: "440000000000000001", username: "quinn", globalName: "Quinn" };
const url = process.env.REDIS_URL ?? DEFAULT_REDIS_URL;
/** A fresh epoch per worker: Playwright reloads this file after a failure, restarting the revisions. */
const RUN = Date.now();
const redis = new Redis(url);
const bot = new Redis(url);

const track = (title: string): Track => ({
  uri: `https://music.youtube.com/watch?v=${title.toLowerCase()}`,
  source: "youtubemusic",
  title,
  author: `${title} Artist`,
  durationMs: 180_000,
  artworkUrl: null,
  requester: { id: owner.id, name: "Quinn", avatarUrl: null },
});

/** The test plays the Bot: a real queue, every edit applied in order and published with a new revision. */
const model = { current: track("Lemon") as Track | null, paused: false, queue: [] as Track[], revision: 2000 };
/** Every action the page asked for, in order. */
const heard: string[] = [];

async function publish(): Promise<void> {
  const state: PlayerState = {
    guildId: GUILD,
    current: model.current,
    positionMs: 0,
    syncedAt: Date.now(),
    paused: model.paused,
    volume: 15,
    loop: "off",
    twentyFourSeven: false,
    queue: model.queue,
    revision: ++model.revision,
    epoch: `queue-e2e-${RUN}`,
    lastSeekAt: null,
    voiceChannelId: "93",
  };
  const event: GuildEvent = {
    type: GuildEventTypes.playerState,
    guildId: GUILD,
    revision: state.revision,
    sequence: state.revision,
    ts: Date.now(),
    data: state,
  };
  await redis.set(RedisKeys.playerState(GUILD), JSON.stringify(state));
  await redis.publish(Channels.guildEvents, JSON.stringify(event));
}

function apply(cmd: PlayerCommand): boolean {
  const c = cmd.command;
  // Like the Bot: an edit naming a track that is no longer at that index is refused (#102).
  if ("uri" in c && "index" in c && model.queue[c.index]?.uri !== c.uri) return false;
  if (c.action === "move" && model.queue[c.from]?.uri !== c.uri) return false;
  // A link's last part is its song's title here.
  const added = track("query" in c ? (c.query.split("/").at(-1) ?? "") : "");
  if (c.action === "play") model.queue = c.next ? [added, ...model.queue] : [...model.queue, added];
  else if (c.action === "move") {
    const next = moveTrack(model.queue, c.from, c.to);
    if (!next) return false;
    model.queue = next;
  } else if (c.action === "remove") model.queue = model.queue.filter((_, i) => i !== c.index);
  else if (c.action === "clear") model.queue = [];
  else if (c.action === "pause" || c.action === "resume") model.paused = c.action === "pause";
  else if (c.action === "skip") model.current = model.queue.shift() ?? null;
  else if (c.action === "playNow") model.current = model.queue.splice(c.index, 1)[0] ?? null;
  else return false;
  return true;
}

const rows = (page: Page) => page.getByTestId("queue-row").locator("b");

test.beforeAll(async () => {
  await redis.sadd(RedisKeys.botGuilds, GUILD);
  await redis.set(
    RedisKeys.playerSummary(GUILD),
    JSON.stringify({ playing: true, queueLength: 0, voiceChannelId: "93" }),
  );
  await publish();
  await bot.subscribe(Channels.botCommands);
  // One command at a time, like the Bot: concurrent edits from two tabs are serialised here.
  let chain = Promise.resolve();
  bot.on("message", (_c, raw) => {
    const cmd = PlayerCommandSchema.parse(JSON.parse(raw));
    // bot:commands is shared by every spec's pages: count only this spec's server.
    if (cmd.guildId !== GUILD) return;
    heard.push(cmd.command.action);
    chain = chain.then(async () => {
      const ok = apply(cmd);
      if (ok) await publish();
      await redis.publish(
        Channels.botCommandResults,
        JSON.stringify({ id: cmd.id, ok, error: ok ? undefined : "invalid-index" }),
      );
    });
  });
});

test.afterAll(async () => {
  await redis.srem(RedisKeys.botGuilds, GUILD);
  await redis.del(RedisKeys.playerState(GUILD), RedisKeys.playerSummary(GUILD));
  await bot.quit();
  await redis.quit();
});

test("add, reorder by keyboard, remove and clear show the same queue in two tabs", async ({ page, context }) => {
  await setFakeDiscordUser(owner, [{ id: GUILD, name: "Queue Club", icon: null, owner: true }]);
  await signInThroughPopup(page, "Quinn");
  await page.goto(`/guilds/${GUILD}`);
  const other = await context.newPage();
  await other.goto(`/guilds/${GUILD}`);

  const field = page.getByRole("searchbox", { name: "เพิ่มเพลง ค้นหาหรือวางลิงก์" });
  for (const title of ["Idol", "Gurenge", "Pretender"]) {
    await field.fill(`https://youtu.be/${title}`);
    await page.getByRole("button", { name: "เล่นลิงก์นี้" }).click();
    await expect(other.getByTestId("queue-row").last()).toContainText(title);
  }
  // The field empty again, the Queue is back under it.
  await field.fill("");

  // Keyboard-only reorder, announced to screen readers.
  await page.getByRole("button", { name: /ย้าย Pretender/ }).focus();
  await page.keyboard.press("ArrowUp");
  await expect(page.locator("[aria-live=polite]").filter({ hasText: "ย้าย Pretender" })).toHaveText(
    "ย้าย Pretender ไปลำดับที่ 2",
  );
  await expect(rows(other)).toHaveText(["Idol", "Pretender", "Gurenge"]);

  await other.getByRole("button", { name: "ลบ Idol ออกจากคิว" }).click({ force: true });
  await expect(rows(page)).toHaveText(["Pretender", "Gurenge"]);

  await page.getByRole("button", { name: "ล้างคิว" }).click();
  await page.getByRole("dialog", { name: "ล้างคิวทั้งหมด?" }).getByRole("button", { name: "ล้างคิว" }).click();
  for (const tab of [other, page]) {
    await expect(tab.getByRole("heading", { name: "เพลงต่อไปเอาอะไรดี" })).toBeVisible();
    await expect(tab.getByTestId("queue-row")).toHaveCount(0);
  }
});

test("two tabs reordering at the same time converge to the server's order", async ({ page, context }) => {
  model.queue = ["A1", "B2", "C3", "D4"].map(track);
  await publish();
  await setFakeDiscordUser(owner, [{ id: GUILD, name: "Queue Club", icon: null, owner: true }]);
  await signInThroughPopup(page, "Quinn");
  await page.goto(`/guilds/${GUILD}`);
  const other = await context.newPage();
  await other.goto(`/guilds/${GUILD}`);
  await expect(rows(other)).toHaveText(["A1", "B2", "C3", "D4"]);
  const base = model.revision;

  await Promise.all([
    (async () => {
      await page.getByRole("button", { name: /ย้าย D4/ }).focus();
      await page.keyboard.press("ArrowUp");
    })(),
    (async () => {
      await other.getByRole("button", { name: /ย้าย A1/ }).focus();
      await other.keyboard.press("ArrowDown");
    })(),
  ]);

  // Both moves applied (one revision each) before reading the server's order.
  await expect.poll(() => model.revision).toBe(base + 2);
  await expect(rows(page)).toHaveText(model.queue.map((t) => t.title));
  await expect(rows(other)).toHaveText(model.queue.map((t) => t.title));
});

test("dragging a row by its handle moves it, and a cancelled drag moves nothing", async ({ page }) => {
  model.queue = ["P1", "Q2", "R3"].map(track);
  await publish();
  await setFakeDiscordUser(owner, [{ id: GUILD, name: "Queue Club", icon: null, owner: true }]);
  await signInThroughPopup(page, "Quinn");
  await page.goto(`/guilds/${GUILD}`);
  await expect(rows(page)).toHaveText(["P1", "Q2", "R3"]);

  const handle = page.getByRole("button", { name: /ย้าย R3/ });
  const first = await page.getByTestId("queue-row").first().boundingBox();
  const box = await handle.boundingBox();
  if (!first || !box) throw new Error("no layout");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  // Past the list's edge: the captured pointer still drives the drag.
  await page.mouse.move(box.x + box.width / 2, first.y - 40, { steps: 8 });
  await page.mouse.up();
  await expect(rows(page)).toHaveText(["R3", "P1", "Q2"]);
  // The screen moves at once (optimistic); the Bot's queue follows when the command lands.
  await expect.poll(() => model.queue.map((t) => t.title)).toEqual(["R3", "P1", "Q2"]);

  // A pointer the browser cancels ends the drag in place.
  const before = model.revision;
  const q2 = page.getByRole("button", { name: /ย้าย Q2/ });
  const q2box = await q2.boundingBox();
  if (!q2box) throw new Error("no layout");
  await page.mouse.move(q2box.x + q2box.width / 2, q2box.y + q2box.height / 2);
  await page.mouse.down();
  await expect(page.locator("[data-dragging]")).toHaveCount(1);
  // Chromium's mouse is pointer 1; a real cancel comes from the browser, not the page.
  await q2.dispatchEvent("pointercancel", { pointerId: 1, isPrimary: true });
  await expect(page.locator("[data-dragging]")).toHaveCount(0);
  await page.mouse.move(q2box.x + q2box.width / 2, first.y - 40, { steps: 4 });
  await page.mouse.up();
  await expect(rows(page)).toHaveText(["R3", "P1", "Q2"]);
  expect(model.revision).toBe(before);
});

test("the Queue works from the keyboard alone, focus is never lost, and clearing asks first (#189)", async ({
  page,
}) => {
  model.current = track("K0");
  model.queue = ["K1", "K2", "K3"].map(track);
  await publish();
  await setFakeDiscordUser(owner, [{ id: GUILD, name: "Queue Club", icon: null, owner: true }]);
  await signInThroughPopup(page, "Quinn");
  await page.goto(`/guilds/${GUILD}`);
  await expect(rows(page)).toHaveText(["K1", "K2", "K3"]);
  const button = (name: string | RegExp) => page.getByRole("button", { name, exact: true });
  const press = async (name: string | RegExp) => {
    await button(name).focus();
    await page.keyboard.press("Enter");
  };

  await press("พัก");
  await expect(button("เล่นต่อ")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(button("พัก")).toBeFocused();
  await press("ข้าม");
  await expect(page.getByTestId("now-title")).toHaveText("K1");
  await expect(button("ข้าม")).toBeFocused();

  // A pasted link is added with its button; emptying the field brings the Queue back under it.
  const field = page.getByRole("searchbox", { name: "เพิ่มเพลง ค้นหาหรือวางลิงก์" });
  await field.focus();
  for (const title of ["K4", "K5"]) {
    await page.keyboard.type(`https://youtu.be/${title}`);
    await press("เล่นลิงก์นี้");
    await expect(rows(page).last()).toHaveText(title);
    await expect(button("เล่นลิงก์นี้")).toBeFocused();
    await press("ล้างคำค้น");
    await expect(field).toBeFocused();
    await expect(field).toHaveValue("");
  }
  await expect(rows(page)).toHaveText(["K2", "K3", "K4", "K5"]);

  await button(/^ย้าย K5/).focus();
  await page.keyboard.press("ArrowUp");
  await expect(rows(page)).toHaveText(["K2", "K3", "K5", "K4"]);
  await expect(button(/^ย้าย K5/)).toBeFocused();
  // Moved on by Tab, the focus is not pulled back to the handle by the next change.
  await page.keyboard.press("Tab");
  await publish();
  await page.waitForTimeout(300);
  await expect(button(/^ย้าย K5/)).not.toBeFocused();

  // The row that takes the place of the one that left, on the same button; the last one's is above it.
  await press("ลบ K3 ออกจากคิว");
  await expect(rows(page)).toHaveText(["K2", "K5", "K4"]);
  await expect(button("ลบ K5 ออกจากคิว")).toBeFocused();
  await press("ลบ K4 ออกจากคิว");
  await expect(rows(page)).toHaveText(["K2", "K5"]);
  await expect(button("ลบ K5 ออกจากคิว")).toBeFocused();
  await press(/^เล่นตอนนี้ K2/);
  await expect(rows(page)).toHaveText(["K5"]);
  await expect(button(/^เล่นตอนนี้ K5/)).toBeFocused();

  heard.length = 0;
  await press("ล้างคิว");
  const confirm = page.getByRole("dialog", { name: "ล้างคิวทั้งหมด?" });
  await expect(confirm).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(confirm).toBeHidden();
  await expect(button("ล้างคิว")).toBeFocused();
  await expect(rows(page)).toHaveText(["K5"]);
  expect(heard).toEqual([]);
  await page.keyboard.press("Enter");
  await expect(confirm).toBeVisible();
  await confirm.getByRole("button", { name: "ล้างคิว" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#queue-title")).toHaveText("เพลงต่อไปเอาอะไรดี");
  await expect(page.locator("#queue-title")).toBeFocused();
  await expect(page.getByTestId("queue-row")).toHaveCount(0);
  await expect.poll(() => heard).toEqual(["clear"]);

  // The last song goes, and the controls with it.
  await press("ข้าม");
  await expect(page.getByRole("heading", { name: "ยังไม่มีเพลงเล่น" })).toBeVisible();
  await expect(page.getByRole("main")).toBeFocused();
});

test("a page with a song and its Queue does not load the empty Queue or the voice channel picker (#187)", async ({
  page,
}) => {
  await setFakeDiscordUser(owner, [{ id: GUILD, name: "Queue Club", icon: null, owner: true }]);
  await signInThroughPopup(page, "Quinn");
  model.current = track("Lemon");
  model.queue = [track("Idol")];
  await publish();
  const scripts: Array<Promise<string>> = [];
  page.on("response", (res) => {
    if (res.url().endsWith(".js")) scripts.push(res.text().catch(() => ""));
  });
  /** Words that only one component's code has. */
  const loaded = async (word: string) => (await Promise.all(scripts)).some((text) => text.includes(word));
  await page.goto(`/guilds/${GUILD}`);
  await expect(rows(page)).toHaveText(["Idol"]);
  await page.waitForLoadState("networkidle");
  // The Queue's own code is among them, so the words can be found.
  expect(await loaded("queue-title")).toBe(true);
  expect(await loaded("empty-queue")).toBe(false);
  expect(await loaded("picker-title")).toBe(false);

  model.queue = [];
  await publish();
  await expect(page.getByTestId("empty-queue")).toBeVisible();
  expect(await loaded("empty-queue")).toBe(true);
});

test.describe("on a touch screen", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 1024, height: 768 } });

  test("the songs are in their places from the first frame, so a finger never lands on another one (#207)", async ({
    page,
  }) => {
    model.current = track("T0");
    model.queue = ["T1", "T2", "T3"].map(track);
    await publish();
    await setFakeDiscordUser(owner, [{ id: GUILD, name: "Queue Club", icon: null, owner: true }]);
    await signInThroughPopup(page, "Quinn");
    // How far each song is below the first one, in every frame that has them.
    await page.addInitScript(() => {
      const seen = new Set<string>();
      Object.assign(window, { seen });
      const look = () => {
        const tops = Array.from(
          document.querySelectorAll("[data-testid=queue-row]"),
          (r) => r.getBoundingClientRect().top,
        );
        if (tops.length > 0) seen.add(tops.map((top) => Math.round(top - (tops[0] ?? 0))).join(" "));
        requestAnimationFrame(look);
      };
      look();
    });
    // The supplied row's code comes late, however fast the machine is.
    const late = Promise.withResolvers<void>();
    await page.route("**/_next/static/chunks/*.js", async (route) => {
      const response = await route.fetch();
      const body = await response.text();
      if (body.includes("swipe-row__toggle")) await late.promise;
      await route.fulfill({ response, body });
    });
    await page.goto(`/guilds/${GUILD}`);
    await expect(page.getByTestId("queue-row")).toHaveCount(3);
    await expect(page.locator(".swipe-row")).toHaveCount(0);
    late.resolve();
    await expect(page.locator(".swipe-row")).toHaveCount(3);
    // Longer than a row glides.
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => Array.from((window as unknown as { seen: Set<string> }).seen))).toEqual([
      "0 64 128",
    ]);
  });

  test("a tap on a song plays it and a swipe that begins on it removes it (#207)", async ({ page }) => {
    model.current = track("T0");
    model.queue = ["T1", "T2", "T3"].map(track);
    await publish();
    await setFakeDiscordUser(owner, [{ id: GUILD, name: "Queue Club", icon: null, owner: true }]);
    await signInThroughPopup(page, "Quinn");
    await page.goto(`/guilds/${GUILD}`);
    await expect(rows(page)).toHaveText(["T1", "T2", "T3"]);
    // The supplied row comes after the first paint, and replaces the one under the finger.
    await expect(page.locator(".swipe-row")).toHaveCount(3);
    heard.length = 0;

    const song = page.getByRole("button", { name: "เล่นตอนนี้ T2" });
    const box = await song.boundingBox();
    if (!box) throw new Error("no layout");
    const [x, y] = [box.x + box.width - 10, box.y + box.height / 2];
    const client = await page.context().newCDPSession(page);
    await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (let i = 1; i <= 12; i++) {
      await client.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x - i * 28, y }] });
      await page.waitForTimeout(16);
    }
    // The finger rests before it lifts: from a moving one the browser makes a fling, and takes the next tap for its end.
    await page.waitForTimeout(150);
    await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(rows(page)).toHaveText(["T1", "T3"]);
    await expect.poll(() => heard).toEqual(["remove"]);

    await page.getByRole("button", { name: "เล่นตอนนี้ T3" }).tap();
    await expect(page.getByTestId("now-title")).toHaveText("T3");
    expect(heard).toEqual(["remove", "playNow"]);
  });
});
