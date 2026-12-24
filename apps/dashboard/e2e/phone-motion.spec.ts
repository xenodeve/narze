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
import { expect, type Locator, type Page, test } from "@playwright/test";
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

const middle = async (locator: Locator) => {
  const box = await locator.boundingBox();
  if (!box) throw new Error("not on screen");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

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
