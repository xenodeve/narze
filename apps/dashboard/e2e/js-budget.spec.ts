import { gzipSync } from "node:zlib";
import { setFakeDiscordUser } from "@narze/fake-discord";
import { DEFAULT_REDIS_URL, type PlayerState, RedisKeys } from "@narze/shared";
import { expect, test } from "@playwright/test";
import Redis from "ioredis";
import { signInThroughPopup } from "./support";

/**
 * How much JavaScript the song page may load, gzip KB, signed in and with an empty cache (#140, #209): the
 * redesign with its motion (#208) as measured plus 1 KB, and never more than v7 before it (405.7 at both widths).
 * Not the target, which is 180 KB (perf.spec.ts). Lower it whenever the page shrinks.
 */
const LIMIT_KB = { 1440: 398.7, 390: 402.3 };

const GUILD = "943000000000000001";
const user = { id: "499300000000000001", username: "bund", globalName: "Bund" };
const redis = new Redis(process.env.REDIS_URL ?? DEFAULT_REDIS_URL);

// Nothing is queued, so the songs an empty Queue suggests load too: the most this page can ask for.
const state: PlayerState = {
  guildId: GUILD,
  current: {
    uri: "https://music.youtube.com/watch?v=lemon",
    source: "youtubemusic",
    title: "Lemon",
    author: "Kenshi Yonezu",
    durationMs: 255_000,
    artworkUrl: null,
    requester: { id: user.id, name: "Bund", avatarUrl: null },
  },
  positionMs: 10_000,
  syncedAt: Date.now(),
  paused: false,
  volume: 15,
  loop: "off",
  twentyFourSeven: false,
  queue: [],
  revision: 1,
  epoch: "js-budget-e2e",
  lastSeekAt: null,
  voiceChannelId: "95",
};

test.beforeAll(async () => {
  await redis.sadd(RedisKeys.botGuilds, GUILD);
  await redis.set(RedisKeys.playerState(GUILD), JSON.stringify(state));
  await redis.set(
    RedisKeys.playerSummary(GUILD),
    JSON.stringify({ playing: true, queueLength: 0, voiceChannelId: "95" }),
  );
});
test.afterAll(async () => {
  await redis.srem(RedisKeys.botGuilds, GUILD);
  await redis.del(RedisKeys.playerState(GUILD), RedisKeys.playerSummary(GUILD));
  await redis.quit();
});

for (const width of [1440, 390] as const) {
  test(`the song page's JavaScript stays within its limit at ${width}px (#140, #209)`, async ({ page }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width, height: 900 });
    await setFakeDiscordUser(user, [{ id: GUILD, name: "Budget Room", icon: null, owner: true }]);
    await signInThroughPopup(page, "Bund");
    // Nothing the page before still waits for counts as this page's.
    await page.goto("about:blank");
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Network.clearBrowserCache");
    const scripts = new Set<string>();
    page.on("response", (res) => {
      if (res.url().includes("/_next/") && res.url().endsWith(".js")) scripts.add(res.url());
    });
    await page.goto(`/guilds/${GUILD}`);
    await expect(page.getByRole("heading", { name: "Lemon" }).first()).toBeVisible();
    await page.waitForLoadState("networkidle");
    // Compressed here: the sizes Chromium reports now and then leave a file out.
    const files = await Promise.all(
      [...scripts].map(async (url) => {
        const file = await page.request.get(url);
        expect(file.ok(), url).toBe(true);
        return { name: url.split("/").at(-1), kb: gzipSync(await file.body()).length / 1024 };
      }),
    );
    files.sort((a, b) => b.kb - a.kb);
    const total = files.reduce((sum, { kb }) => sum + kb, 0);
    const list = files.map(({ name, kb }) => `${kb.toFixed(1)} ${name}`).join("\n");
    expect(total, `${total.toFixed(1)} KB in ${files.length} files:\n${list}`).toBeLessThanOrEqual(LIMIT_KB[width]);
  });
}
