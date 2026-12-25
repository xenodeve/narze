import { setFakeDiscordUser } from "@narze/fake-discord";
import { Channels, DEFAULT_REDIS_URL, GuildEventTypes, type PlayerState, RedisKeys } from "@narze/shared";
import { expect, type Page, test } from "@playwright/test";
import Redis from "ioredis";
import { currentGuild, signInThroughPopup } from "./support";

/** A part of the page that cannot be loaded, and a heart without an answer (#227): the rest goes on. */
const G = "963000000000000001";
const mew = { id: "499830000000000001", username: "mew", globalName: "Mew" };
const redis = new Redis(process.env.REDIS_URL ?? DEFAULT_REDIS_URL);
const lost = "โหลดส่วนนี้ไม่สำเร็จ";
const state: PlayerState = {
  guildId: G,
  current: {
    uri: "https://www.youtube.com/watch?v=lemon",
    source: "youtubemusic",
    title: "Lemon",
    author: "Kenshi Yonezu",
    durationMs: 240_000,
    artworkUrl: null,
    requester: { id: mew.id, name: "Mew", avatarUrl: null },
  },
  positionMs: 0,
  syncedAt: Date.now(),
  paused: true,
  volume: 15,
  loop: "off",
  twentyFourSeven: false,
  queue: [],
  revision: 1,
  epoch: "lost-part",
  lastSeekAt: null,
  voiceChannelId: "963000000000000093",
};

/** From here on no file of the site can be had that the page has not got yet, as after a deploy. */
async function filesGone(page: Page) {
  const files = "**/_next/static/**";
  await page.waitForLoadState("networkidle");
  await page.route(files, (route) => route.abort());
  return () => page.unroute(files);
}
/** The files that hold `words` cannot be had, from the start. */
const without = (page: Page, words: string) =>
  page.route("**/_next/static/**/*.js*", async (route) => {
    const response = await route.fetch();
    return (await response.text()).includes(words) ? route.abort() : route.fulfill({ response });
  });
const enter = async (page: Page, path = "/") => {
  await setFakeDiscordUser(mew, [{ id: G, name: "Small Club", icon: null, owner: true }]);
  await signInThroughPopup(page, "Mew");
  await page.goto(`/guilds/${G}`);
  await expect(currentGuild(page)).toContainText("Small Club");
  await page.goto(path);
};

test.beforeAll(async () => {
  await redis.sadd(RedisKeys.botGuilds, G);
});
test.beforeEach(async () => {
  await redis.del(RedisKeys.playerState(G), RedisKeys.playerSummary(G));
});
test.afterAll(async () => {
  await redis.srem(RedisKeys.botGuilds, G);
  await redis.del(RedisKeys.playerState(G), RedisKeys.playerSummary(G));
  await redis.quit();
});

test("the phone's list of servers that cannot load leaves the page, and can be tried again", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await enter(page, "/library");
  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toBeVisible();
  const back = await filesGone(page);
  await currentGuild(page).click();
  const alert = page.getByRole("alert").filter({ hasText: lost });
  await expect(alert).toBeVisible();
  await expect(heading).toBeVisible();
  await back();
  await alert.getByRole("button", { name: "ลองอีกครั้ง" }).click();
  await expect(alert).toHaveCount(0);
  await expect(heading).toBeVisible();
  await currentGuild(page).click();
  await expect(page.getByRole("dialog", { name: "เปลี่ยนเซิร์ฟเวอร์" })).toBeVisible();
});

test("the found songs that cannot load leave the field and the page", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await enter(page, "/library");
  const field = page.getByRole("searchbox").first();
  await expect(field).toBeEnabled();
  await filesGone(page);
  await field.fill("lemon");
  await expect(page.getByRole("alert").filter({ hasText: lost })).toBeVisible();
  await expect(field).toHaveValue("lemon");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("the playing bar that cannot load leaves the page", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await enter(page, "/library");
  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toBeVisible();
  await filesGone(page);
  await expect(async () => {
    await redis.set(RedisKeys.playerState(G), JSON.stringify(state));
    await redis.publish(
      Channels.guildEvents,
      JSON.stringify({
        type: GuildEventTypes.playerState,
        guildId: G,
        revision: 1,
        sequence: 1,
        ts: Date.now(),
        data: state,
      }),
    );
    await expect(page.getByRole("alert").filter({ hasText: lost })).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 10_000 });
  await expect(heading).toBeVisible();
});

test("the page itself that cannot load leaves the menu and the servers", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await redis.set(RedisKeys.playerState(G), JSON.stringify(state));
  await enter(page, "/library");
  await without(page, "now-avatar");
  await page.goto(`/guilds/${G}`);
  await expect(page.getByRole("main").getByRole("alert").filter({ hasText: lost })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "เซิร์ฟเวอร์ของคุณ" })).toContainText("Small Club");
});

test("a drawing that cannot load is only not there", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await enter(page, "/library");
  await without(page, "data-bot-avatar");
  await page.goto("/settings");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForTimeout(2000);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: lost })).toHaveCount(0);
});

test("a heart that gets no answer gives up, and the likes load again", async ({ page }) => {
  await enter(page);
  const like = (title: string) => ({
    title,
    artist: "Kenshi Yonezu",
    duration: 240_000,
    thumbnail: null,
    uri: `https://www.youtube.com/watch?v=${title}`,
    likedAt: "2026-12-25T00:00:00+00:00",
  });
  let stored = [like("Lemon")];
  await page.route("**/api/library/likes**", (route) =>
    // The heart's own request is never answered.
    route.request().method() === "GET" ? route.fulfill({ json: stored }) : undefined,
  );
  await page.goto("/library");
  const rows = page.getByTestId("library-track");
  await expect(rows).toHaveText([/Lemon/]);
  await rows.getByRole("button", { name: /ถูกใจ/ }).click();
  await expect(rows).toHaveCount(0);
  // Another tab likes a song meanwhile.
  stored = [like("Idol"), ...stored];
  await expect(rows).toHaveText([/Idol/, /Lemon/], { timeout: 15_000 });
});
