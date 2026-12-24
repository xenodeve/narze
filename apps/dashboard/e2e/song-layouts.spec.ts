import AxeBuilder from "@axe-core/playwright";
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
import { RECORD, started } from "./recorder";
import { currentGuild, signInThroughPopup } from "./support";

/** #199: the song page's layouts on a wide screen. */
const guild = (n: number) => `966000000000000${String(n).padStart(3, "0")}`;
const G_ONE = guild(1);
const G_TWO = guild(2);
/** Its member is not in voice: no Control Permission. */
const G_LOCKED = guild(3);
const G_IDLE = guild(4);
/** The Bot is in it and plays there; no user of this spec is a member. */
const G_FOREIGN = guild(5);
const MANY = Array.from({ length: 12 }, (_, i) => guild(100 + i));
const ALL = [G_ONE, G_TWO, G_LOCKED, G_IDLE, G_FOREIGN, ...MANY];
const lin = { id: "499660000000000001", username: "lin", globalName: "Lin" };
/** A Developer from NARZE_DEVELOPER_IDS (a11y.spec). */
const dev = { id: "490000000000000413", username: "devdash110", globalName: "Devi" };

const url = process.env.REDIS_URL ?? DEFAULT_REDIS_URL;
const redis = new Redis(url);
const bot = new Redis(url);
const received: PlayerCommand[] = [];
/** New per run: the Backend drops an older revision of an epoch it has seen. */
const EPOCH = `layouts-e2e-${Date.now()}`;
const revisions = new Map<string, number>();
let ok = true;

const track = (title: string) => ({
  uri: `https://music.youtube.com/watch?v=layouts-${title}`,
  source: "youtubemusic" as const,
  title,
  author: "Narze Test",
  durationMs: 240_000,
  artworkUrl: null,
  requester: { id: lin.id, name: "Lin", avatarUrl: null },
});

/** The Bot's side of the contract: the keys, then the event. */
async function publish(guildId: string, title: string | null, change: Partial<PlayerState> = {}): Promise<void> {
  const revision = (revisions.get(guildId) ?? 0) + 1;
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
    queue: [],
    revision,
    epoch: EPOCH,
    lastSeekAt: null,
    voiceChannelId: "96",
    ...change,
  };
  await redis.set(RedisKeys.playerState(guildId), JSON.stringify(state));
  await redis.set(
    RedisKeys.playerSummary(guildId),
    JSON.stringify({ playing: title !== null && !state.paused, queueLength: state.queue.length, voiceChannelId: "96" }),
  );
  await send(guildId, GuildEventTypes.playerState, revision, state);
}

/** The Player is destroyed: no guild summary goes with it. */
async function gone(guildId: string): Promise<void> {
  await redis.del(RedisKeys.playerState(guildId), RedisKeys.playerSummary(guildId));
  await send(guildId, GuildEventTypes.playerGone, 0, null);
}

const send = (guildId: string, type: string, revision: number, data: unknown) =>
  redis.publish(
    Channels.guildEvents,
    JSON.stringify({ type, guildId, revision, sequence: revision, ts: Date.now(), data }),
  );

test.beforeAll(async () => {
  await redis.sadd(RedisKeys.botGuilds, ...ALL);
  await bot.subscribe(Channels.botCommands);
  bot.on("message", (_channel, raw) => {
    const command = PlayerCommandSchema.parse(JSON.parse(raw));
    // bot:commands is shared by every spec's pages: count only this spec's servers.
    if (!ALL.includes(command.guildId)) return;
    received.push(command);
    const answer = ok ? { id: command.id, ok: true } : { id: command.id, ok: false, error: "failed" };
    void redis.publish(Channels.botCommandResults, JSON.stringify(answer));
  });
});

test.beforeEach(async () => {
  received.length = 0;
  ok = true;
  for (const id of ALL) await gone(id);
});

test.afterAll(async () => {
  await redis.srem(RedisKeys.botGuilds, ...ALL);
  for (const id of ALL) await redis.del(RedisKeys.playerState(id), RedisKeys.playerSummary(id));
  await bot.quit();
  await redis.quit();
});

const mine = [
  { id: G_ONE, name: "First Hall", icon: null, owner: true },
  { id: G_TWO, name: "Second Hall", icon: null, owner: true },
  { id: G_LOCKED, name: "Locked Hall", icon: null, owner: false },
  { id: G_IDLE, name: "Silent Hall", icon: null, owner: true },
];

async function signIn(page: Page, guilds = mine): Promise<void> {
  await setFakeDiscordUser(lin, guilds);
  await signInThroughPopup(page, "Lin");
}

/** Chosen earlier in this browser; the next page load reads it. */
const choose = (page: Page, layout: string) =>
  page.evaluate((value) => window.localStorage.setItem("narze.songLayout", value), layout);

const menu = (page: Page) => page.getByRole("navigation", { name: "เมนูหลัก" });
const card = (page: Page, name: string) => page.getByTestId("room-card").filter({ hasText: name });

test("the layout is chosen in Settings, survives a reload, and the menu leads to it", async ({ page }) => {
  await publish(G_ONE, "Lemon", { queue: [track("Idol")] });
  await signIn(page);
  await page.goto(`/guilds/${G_ONE}`);
  await expect(page.getByTestId("queue-column")).toBeVisible();
  // The server is remembered once the list of servers came, which can be after the Queue.
  await expect(currentGuild(page)).toContainText("First Hall");

  await page.goto("/settings");
  const choice = page.getByRole("radiogroup", { name: "หน้าเพลงแบบไหน" });
  await expect(choice.getByRole("radio", { name: /แผ่นเลื่อน/ })).toBeChecked();
  // The words are part of the target.
  await choice.getByText("จอแบ่งครึ่ง").click();
  await page.reload();
  await expect(choice.getByRole("radio", { name: /จอแบ่งครึ่ง/ })).toBeChecked();
  await menu(page).getByRole("link", { name: "เพลง", exact: true }).click();
  await expect(page).toHaveURL(`/guilds/${G_ONE}`);
  await expect(page.getByTestId("split")).toBeVisible();

  await page.goto("/settings");
  await choice.getByRole("radio", { name: /จอแบ่งครึ่ง/ }).press("ArrowDown");
  await expect(choice.getByRole("radio", { name: /รวมห้อง/ })).toBeChecked();
  await menu(page).getByRole("link", { name: "เพลง", exact: true }).click();
  await expect(page).toHaveURL("/rooms");
  await expect(menu(page).getByRole("link", { name: "เพลง", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(card(page, "First Hall")).toContainText("Lemon");
});

test("only the chosen layout's code is loaded", async ({ page }) => {
  await publish(G_ONE, "Lemon");
  await signIn(page);
  // From the network every time: a cached script would hide what a layout loads.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  /** Test ids stay in the built code, so they tell which layout a script holds. */
  const loaded = async (layout: string) => {
    await choose(page, layout);
    const scripts: Array<Promise<string>> = [];
    const listen = (res: import("@playwright/test").Response) => {
      if (res.url().includes("/_next/") && res.url().includes(".js")) scripts.push(res.text().catch(() => ""));
    };
    page.on("response", listen);
    await page.goto(`/guilds/${G_ONE}`);
    await expect(page.getByTestId("now-title")).toHaveText("Lemon");
    await page.waitForLoadState("networkidle");
    page.off("response", listen);
    const code = (await Promise.all(scripts)).join("\n");
    expect(code).toContain("now-title");
    return { split: code.includes("split-queue"), rooms: code.includes("room-card") };
  };
  expect(await loaded("sheet")).toEqual({ split: false, rooms: false });
  expect(await loaded("split")).toEqual({ split: true, rooms: false });
  expect(await loaded("rooms")).toEqual({ split: false, rooms: true });
});

test("split screen has the song, one Queue and adding songs at once; a phone keeps its player", async ({ page }) => {
  await publish(G_ONE, "Lemon", { queue: [track("Idol"), track("Yoru")] });
  await signIn(page);
  await choose(page, "split");
  await page.goto(`/guilds/${G_ONE}`);
  const split = page.getByTestId("split");
  await expect(split.getByTestId("now-title")).toHaveText("Lemon");
  await expect(split.getByTestId("queue-row")).toHaveCount(2);
  await expect(split.getByRole("region", { name: "เพิ่มเพลง" }).getByRole("searchbox")).toBeVisible();
  // The shell's own column is not there as well, nor the button that would hide it.
  await expect(page.getByTestId("queue-column")).toHaveCount(0);
  await expect(page.locator("#queue-title")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "ซ่อนคิว" })).toHaveCount(0);
  // Every other page still has it.
  await menu(page).getByRole("link", { name: "ที่ถูกใจ" }).click();
  await expect(page.getByTestId("queue-column").getByTestId("queue-row")).toHaveCount(2);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/guilds/${G_ONE}`);
  await expect(page.getByTestId("phone-player")).toBeVisible();
  await expect(split).toHaveCount(0);
});

test("all rooms: each room is live and its buttons act on its own server only", async ({ page }) => {
  await publish(G_ONE, "Lemon", { queue: [track("Idol")] });
  await publish(G_TWO, "Gurenge");
  await publish(G_LOCKED, "Yoru");
  await publish(G_FOREIGN, "Secret");
  await signIn(page);
  await page.goto("/rooms");
  await expect(page.getByTestId("room-card")).toHaveCount(3);
  await expect(page.getByRole("heading", { name: "กำลังเล่น 3 ห้อง" })).toBeVisible();
  await expect(card(page, "First Hall")).toContainText("อีก 1 เพลงในคิว");
  // The shell's bar would be a second set of buttons for one of them.
  await expect(page.getByTestId("playing-bar")).toHaveCount(0);

  await card(page, "Second Hall").getByRole("button", { name: "พัก", exact: true }).click();
  await expect(card(page, "Second Hall").getByRole("button", { name: "เล่นต่อ", exact: true })).toBeVisible();
  await expect(card(page, "First Hall").getByRole("button", { name: "พัก", exact: true })).toBeVisible();
  await card(page, "First Hall").getByRole("button", { name: "ข้าม", exact: true }).click();
  await expect
    .poll(() => received.map((c) => [c.guildId, c.command.action]))
    .toEqual([
      [G_TWO, "pause"],
      [G_ONE, "skip"],
    ]);

  // No Control Permission: it says so, and has no button that does nothing.
  await expect(card(page, "Locked Hall")).toContainText("ดูได้อย่างเดียว");
  await expect(card(page, "Locked Hall").getByRole("button")).toHaveCount(0);

  // A paused room stays in the list, after a reload too.
  await publish(G_TWO, "Gurenge", { paused: true });
  await expect(card(page, "Second Hall").getByRole("button", { name: "เล่นต่อ", exact: true })).toBeVisible();
  await page.reload();
  await expect(card(page, "Second Hall").getByRole("button", { name: "เล่นต่อ", exact: true })).toBeVisible();

  ok = false;
  await card(page, "First Hall").getByRole("button", { name: "ข้าม", exact: true }).click();
  await expect(card(page, "First Hall").getByRole("alert")).toHaveText("ทำไม่สำเร็จ ลองอีกครั้ง");
  await expect(card(page, "Second Hall").getByRole("alert")).toHaveCount(0);
});

test("all rooms with nothing playing; a room enters when its song starts and leaves when it ends", async ({ page }) => {
  await signIn(page);
  await page.addInitScript(RECORD);
  await page.goto("/rooms");
  await expect(page.getByText("ตอนนี้ยังไม่มีห้องไหนเปิดเพลง")).toBeVisible();
  const idle = page.getByRole("list", { name: "ยังว่าง" });
  await expect(idle.getByRole("link")).toHaveCount(4);

  // Only a card that joins a list fades in: not on load, and the others neither fade nor glide (#208).
  const fades = async () => (await started(page)).filter(([what]) => what === "script").map(([, where]) => where);
  expect(await fades()).toEqual([]);
  await publish(G_ONE, "Lemon");
  await expect(card(page, "First Hall")).toContainText("Lemon");
  await expect(idle.getByRole("link", { name: /First Hall/ })).toHaveCount(0);
  expect(await fades()).toEqual(["room-card"]);
  await publish(G_TWO, "Gurenge");
  await expect(page.getByTestId("room-card")).toHaveCount(2);
  expect(await fades()).toEqual(["room-card"]);
  // 24/7 keeps the Player after the last song; otherwise it is destroyed. Both leave.
  await publish(G_ONE, null, { twentyFourSeven: true });
  await expect(card(page, "First Hall")).toHaveCount(0);
  await gone(G_TWO);
  await expect(page.getByTestId("room-card")).toHaveCount(0);
  await expect(idle.getByRole("link")).toHaveCount(4);
});

test("a press on a room shows its song and one Queue beside the list, and makes it the current server", async ({
  page,
}) => {
  await publish(G_ONE, "Lemon");
  await publish(G_TWO, "Gurenge", { queue: [track("Idol")] });
  await signIn(page);
  await choose(page, "rooms");
  await page.goto("/rooms");
  await card(page, "Second Hall").getByRole("link").click();
  await expect(page).toHaveURL(`/guilds/${G_TWO}`);
  await expect(page.getByTestId("now-title")).toHaveText("Gurenge");
  await expect(card(page, "Second Hall").getByRole("link")).toHaveAttribute("aria-current", "page");
  await expect(card(page, "First Hall")).toContainText("Lemon");
  await expect(page.locator("#queue-title")).toHaveCount(1);
  await expect(page.getByTestId("queue-row")).toHaveCount(1);
  // The list is the menu's own there, and the address of all rooms opens on the current server.
  await expect(page.getByRole("navigation", { name: "เซิร์ฟเวอร์ของคุณ" })).toHaveCount(0);
  await page.goto("/rooms");
  await expect(page.getByTestId("now-title")).toHaveText("Gurenge");
});

test("all rooms lists only the user's own servers, for an Admin too", async ({ page }) => {
  await publish(G_ONE, "Lemon");
  await publish(G_FOREIGN, "Secret");
  await setFakeDiscordUser(dev, [{ id: G_ONE, name: "First Hall", icon: null, owner: false }]);
  await signInThroughPopup(page, "Devi");
  await page.goto("/rooms");
  await expect(page.getByTestId("room-card")).toHaveCount(1);
  await publish(G_FOREIGN, "Secret again");
  await publish(G_ONE, "Idol");
  await expect(card(page, "First Hall")).toContainText("Idol");
  await expect(page.getByTestId("room-card")).toHaveCount(1);
});

test("a list that cannot load says so and tries again", async ({ page }) => {
  await publish(G_ONE, "Lemon");
  await signIn(page);
  await page.route("**/api/me/playing", (route) => route.abort());
  await page.goto("/rooms");
  await expect(page.getByText("โหลดรายชื่อห้องไม่ได้")).toBeVisible();
  await page.unroute("**/api/me/playing");
  await page.getByRole("main").getByRole("button", { name: "ลองอีกครั้ง" }).click();
  await expect(card(page, "First Hall")).toContainText("Lemon");
});

test("a phone has no layouts: Settings does not offer them, and all rooms leads home", async ({ page }) => {
  await signIn(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "ความเป็นส่วนตัว" })).toBeVisible();
  await expect(page.getByRole("radiogroup", { name: "หน้าเพลงแบบไหน" })).toBeHidden();
  await page.goto("/rooms");
  await expect(page).toHaveURL("/");
});

test("no layout scrolls sideways or has an axe violation at 1024 and 1440 px, light and dark, with many rooms", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const long = "A server with a rather long name that must be cut";
  for (const id of [G_ONE, G_LOCKED, ...MANY])
    await publish(id, "A song title that is much longer than its card is wide", {
      queue: Array.from({ length: 12 }, (_, i) => track(`Queued song number ${i} with a long title`)),
    });
  await signIn(page, [...mine, ...MANY.map((id, i) => ({ id, name: `${long} ${i}`, icon: null, owner: true }))]);
  const found: string[] = [];
  for (const [layout, route, rows] of [
    ["split", `/guilds/${G_ONE}`, "queue-row"],
    ["rooms", "/rooms", "room-card"],
    ["rooms", `/guilds/${G_ONE}`, "room-card"],
    // Without a song.
    ["split", `/guilds/${G_IDLE}`, "split-queue"],
    ["rooms", `/guilds/${G_IDLE}`, "room-card"],
  ] as const) {
    await choose(page, layout);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(route);
    await expect(page.getByTestId(rows).first()).toBeVisible();
    await page.waitForLoadState("networkidle");
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      for (const width of [901, 1024, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        // Past the colours' and the columns' change.
        await page.waitForTimeout(400);
        const where = `${layout} ${route} @${width} ${scheme}`;
        const over = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        if (over > 0) found.push(`${where}: +${over}px`);
        // What a column clips does not widen the page, so the buttons are measured themselves.
        const cut = await page
          .getByRole("main")
          .getByRole("button")
          .evaluateAll(
            (buttons) =>
              buttons.filter((b) => {
                const box = b.getBoundingClientRect();
                return box.width > 0 && (box.left < 0 || box.right > innerWidth);
              }).length,
          );
        if (cut > 0) found.push(`${where}: ${cut} buttons cut off`);
        // A card clips what a long title pushes out of it.
        const clipped = await page.getByTestId("room-card").evaluateAll(
          (cards) =>
            cards.filter((c) => {
              const edge = c.getBoundingClientRect().right;
              return [...c.querySelectorAll("button")].some((b) => b.getBoundingClientRect().right > edge);
            }).length,
        );
        if (clipped > 0) found.push(`${where}: ${clipped} cards cut their buttons off`);
        // The same elements at every width: axe reads each colour scheme at the widest, and the narrowest once.
        if (width === 1024 || (width === 901 && scheme === "dark")) continue;
        const axe = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
          .exclude("canvas")
          .analyze();
        found.push(...axe.violations.map((v) => `${where} ${v.id}: ${v.nodes[0]?.target.join(" ")}`));
      }
    }
  }
  expect(found).toEqual([]);
});
