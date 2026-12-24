import { setFakeDiscordUser } from "@narze/fake-discord";
import { DEFAULT_REDIS_URL, type PlayerState, RedisKeys, type Track } from "@narze/shared";
import { type CDPSession, expect, type Locator, type Page, test } from "@playwright/test";
import Redis from "ioredis";
import { signInThroughPopup } from "./support";

/**
 * #208: what the phone's sheets cost while they move, with the CPU four times slower. A measurement run like
 * perf.spec.ts, for a machine that does nothing else: PERF=1 bun run e2e e2e/motion-perf.spec.ts --workers=1
 */
test.skip(!process.env.PERF, "measurement run only (PERF=1)");
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const GUILD = "954100000000000001";
const user = { id: "499610000000000001", username: "taro", globalName: "Taro" };
const redis = new Redis(process.env.REDIS_URL ?? DEFAULT_REDIS_URL);
const MOVES = 30;

const track = (title: string): Track => ({
  uri: `https://music.youtube.com/watch?v=perf-${encodeURIComponent(title)}`,
  source: "youtubemusic",
  title,
  author: "Narze Test",
  durationMs: 240_000,
  artworkUrl: null,
  requester: { id: user.id, name: "Taro", avatarUrl: null },
});

// Paused, so that the clock costs nothing.
const state: PlayerState = {
  guildId: GUILD,
  current: track("Lemon"),
  positionMs: 60_000,
  syncedAt: Date.now(),
  paused: true,
  volume: 40,
  loop: "off",
  twentyFourSeven: false,
  queue: Array.from({ length: 30 }, (_, i) => track(`Song ${i}`)),
  revision: 1,
  epoch: `motion-perf-${Date.now()}`,
  lastSeekAt: null,
  voiceChannelId: "96",
};

test.beforeAll(async () => {
  await redis.sadd(RedisKeys.botGuilds, GUILD);
  await redis.set(RedisKeys.playerState(GUILD), JSON.stringify(state));
});
test.afterAll(async () => {
  await redis.srem(RedisKeys.botGuilds, GUILD);
  await redis.del(RedisKeys.playerState(GUILD));
  await redis.quit();
});

const OBSERVE = `
window.__long = [];
new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push(Math.round(e.duration)); }).observe({ type: "longtask" });
window.__gaps = [];
{ let last = 0; const tick = (t) => { if (last) window.__gaps.push(t - last); last = t; requestAnimationFrame(tick); }; requestAnimationFrame(tick); }`;

type Counts = { LayoutCount: number; RecalcStyleCount: number; RecalcStyleDuration: number };
const counts = async (cdp: CDPSession): Promise<Counts> => {
  const { metrics } = await cdp.send("Performance.getMetrics");
  return Object.fromEntries(metrics.map(({ name, value }) => [name, value])) as unknown as Counts;
};

/** One moment from its start to its rest: the long tasks in it, and how far apart its frames were. */
async function measure(page: Page, label: string, run: () => Promise<unknown>): Promise<number[]> {
  await page.evaluate(() => {
    const w = window as unknown as { __long: number[]; __gaps: number[] };
    w.__long.length = 0;
    w.__gaps.length = 0;
  });
  await run();
  await page.waitForTimeout(700);
  const { long, gaps } = await page.evaluate(() => {
    const w = window as unknown as { __long: number[]; __gaps: number[] };
    return { long: [...w.__long], gaps: [...w.__gaps].sort((a, b) => a - b) };
  });
  const p95 = gaps[Math.floor(gaps.length * 0.95)] ?? 0;
  console.log(`PERF ${label}: long tasks [${long}] ms, frames p95 ${p95.toFixed(1)} ms`);
  return long;
}

const middle = async (locator: Locator) => {
  const box = await locator.boundingBox();
  if (!box) throw new Error("not on screen");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

/** A finger that sets off, moves `MOVES` times and lets go; what those moves cost, without what starts and ends it. */
async function finger(cdp: CDPSession, label: string, from: Locator, dy: number): Promise<Counts> {
  const { x, y } = await middle(from);
  const at = (to: number) =>
    cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y + to }] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  // Past the point where it is known what the finger moves.
  const step = dy / (MOVES + 4);
  for (let i = 1; i <= 4; i++) await at(step * i);
  await new Promise((resolve) => setTimeout(resolve, 250));
  const before = await counts(cdp);
  for (let i = 5; i <= MOVES + 4; i++) {
    await at(step * i);
    await new Promise((resolve) => setTimeout(resolve, 16));
  }
  const after = await counts(cdp);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  const cost = {
    LayoutCount: after.LayoutCount - before.LayoutCount,
    RecalcStyleCount: after.RecalcStyleCount - before.RecalcStyleCount,
    RecalcStyleDuration: (after.RecalcStyleDuration - before.RecalcStyleDuration) * 1000,
  };
  console.log(
    `PERF ${label}, ${MOVES} moves: ${cost.LayoutCount} layouts, ${cost.RecalcStyleCount} styles in ${cost.RecalcStyleDuration.toFixed(1)} ms`,
  );
  return cost;
}

test("the phone's sheets move without a long task, and a finger costs no layout (#208)", async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(OBSERVE);
  await setFakeDiscordUser(user, [{ id: GUILD, name: "Slow Pocket", icon: null, owner: true }]);
  await signInThroughPopup(page, "Taro");
  await page.goto(`/guilds/${GUILD}`);
  await expect(page.getByTestId("now-title")).toHaveText("Lemon");
  await page.waitForLoadState("networkidle");

  const player = page.getByTestId("phone-player");
  const queue = page.getByTestId("phone-queue");
  const fold = page.getByRole("button", { name: "ย่อเพลงลง" });
  const unfold = page.getByTestId("playing-bar").getByRole("button", { name: /เปิดหน้าเพลง/ });
  const pullUp = page.getByRole("button", { name: /^เปิดคิว/ });
  const pushDown = page.getByRole("button", { name: "ย่อคิวลง" });
  // Over a page of its own, so that no navigation is in the numbers; and once each, so that all the code is here.
  await fold.click();
  await expect(player).toHaveCount(0);
  await page.getByRole("navigation", { name: "เมนูหลัก" }).getByRole("link", { name: "ค้นหา", exact: true }).click();
  await expect(page).toHaveURL("/search");
  await unfold.click();
  await pullUp.click();
  await expect(queue.getByTestId("queue-row")).toHaveCount(30);
  await page.waitForTimeout(700);
  await pushDown.click();
  await page.waitForTimeout(700);

  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable");
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  const long: Record<string, number[]> = {};
  const moved: Record<string, Counts> = {};

  long.fold = await measure(page, "fold by button", () => fold.click());
  long.unfold = await measure(page, "unfold by button", () => unfold.click());
  long["fold by finger"] = await measure(page, "fold by finger", async () => {
    moved.fold = await finger(cdp, "fold by finger", page.getByTestId("now-title"), 420);
  });
  await expect(player).toHaveCount(0);
  await unfold.click();
  await page.waitForTimeout(700);
  // Reported only: the list mounts here, and what a press may cost is not what a frame may.
  await measure(page, "Queue by finger", async () => {
    moved.queue = await finger(cdp, "Queue by finger", pullUp, -420);
  });
  await expect(queue).toHaveAttribute("data-up", "true");
  await measure(page, "drag of a row", async () => {
    await finger(cdp, "drag of a row", queue.getByRole("button", { name: /^ย้าย Song 1 / }), 200);
  });

  for (const [what, tasks] of Object.entries(long))
    expect(
      tasks.filter((ms) => ms > 50),
      what,
    ).toEqual([]);
  for (const [what, cost] of Object.entries(moved)) expect(cost.LayoutCount, what).toBeLessThanOrEqual(2);
});
