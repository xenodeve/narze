import { setFakeDiscordUser } from "@narze/fake-discord";
import { Channels, DEFAULT_REDIS_URL, PlayerCommandSchema, RedisKeys } from "@narze/shared";
import { expect, test } from "@playwright/test";
import Redis from "ioredis";
import { signInThroughPopup } from "./support";

const G = "941000000000000001";
const pim = { id: "490000000000000309", username: "pim109", globalName: "Pim" };
const url = process.env.REDIS_URL ?? DEFAULT_REDIS_URL;
const redis = new Redis(url);
const bot = new Redis(url);
const received: unknown[] = [];

test.beforeAll(async () => {
  await redis.sadd(RedisKeys.botGuilds, G);
  await redis.hset(RedisKeys.voiceStates(G), pim.id, "93");
  // Start from the feed, not a copy an earlier run cached.
  await redis.del(RedisKeys.chart("th"), RedisKeys.chart("us"));
  await bot.subscribe(Channels.botCommands);
  bot.on("message", (_c, raw) => {
    const command = PlayerCommandSchema.parse(JSON.parse(raw));
    // bot:commands is shared by every spec's pages: count only this spec's server.
    if (command.guildId !== G) return;
    received.push(command);
    void redis.publish(Channels.botCommandResults, JSON.stringify({ id: command.id, ok: true }));
  });
});

test.afterAll(async () => {
  await redis.srem(RedisKeys.botGuilds, G);
  await redis.del(RedisKeys.voiceStates(G));
  await bot.quit();
  await redis.quit();
});

test("Search shows the chart until something is typed; a song plays; a chart that is down says so (#109, AC3, AC4, #185)", async ({
  page,
}) => {
  await setFakeDiscordUser(pim, [{ id: G, name: "Chart Club", icon: null, owner: false }]);
  await signInThroughPopup(page, "Pim");
  const thai: string[] = [];
  page.on("request", (r) => r.url().includes("/api/charts/th") && thai.push(r.url()));
  await page.goto("/search");
  const chart = page.getByRole("region", { name: "ชาร์ตเพลง" });
  await expect(chart.getByTestId("chart-entry")).toHaveText([/1.*Lemon.*Kenshi Yonezu/, /2.*Idol.*YOASOBI/]);
  // Typing puts the results in its place; clearing brings it back as it was, without asking again.
  const box = page.getByRole("searchbox", { name: "ค้นหาเพลง ศิลปิน หรืออัลบั้ม" });
  await box.fill("lemon");
  await expect(chart).toBeHidden();
  await box.fill("");
  await expect(chart.getByTestId("chart-entry")).toHaveCount(2);
  expect(thai).toHaveLength(1);

  await chart.getByRole("button", { name: "เล่น Lemon จากชาร์ต" }).click();
  await page
    .getByRole("dialog", { name: "เลือกเซิร์ฟเวอร์" })
    .getByRole("button", { name: /Chart Club/ })
    .click();
  await expect.poll(() => received.length).toBeGreaterThan(0);
  expect(received.at(-1)).toMatchObject({ guildId: G, command: { action: "play", query: "Lemon Kenshi Yonezu" } });

  const asked: string[] = [];
  page.on("request", (r) => r.url().includes("/api/charts/us") && asked.push(r.url()));
  await chart.getByRole("tab", { name: "สหรัฐฯ" }).click();
  await expect(chart.getByRole("status")).toHaveText(/ชาร์ตนี้ยังโหลดไม่ได้/);
  await expect(chart.getByTestId("chart-entry")).toHaveCount(0);
  // Asked once while the tab stays open, not in a loop (#161: 212 requests in 5 s on the real stack).
  await page.waitForTimeout(1500);
  expect(asked).toHaveLength(1);
  // Coming back to the tab tries again, once.
  await chart.getByRole("tab", { name: "ไทย" }).click();
  await chart.getByRole("tab", { name: "สหรัฐฯ" }).click();
  await expect(chart.getByRole("status")).toHaveText(/ชาร์ตนี้ยังโหลดไม่ได้/);
  await page.waitForTimeout(1500);
  expect(asked).toHaveLength(2);
});

test("when the source is down, the last chart shows with its date (#109, AC3)", async ({ page }) => {
  const old = Date.now() - 4 * 24 * 60 * 60_000;
  await redis.set(
    RedisKeys.chart("us"),
    JSON.stringify({
      region: "us",
      title: "Top Songs",
      sourceUpdatedAt: "",
      fetchedAt: old,
      stale: false,
      entries: [
        {
          rank: 1,
          title: "Old Song",
          artist: "Someone",
          artwork: null,
          appleUrl: null,
          spotifyUrl: null,
          artistImage: null,
          movement: null,
          previousRank: null,
        },
      ],
    }),
  );
  await setFakeDiscordUser(pim, [{ id: G, name: "Chart Club", icon: null, owner: false }]);
  await signInThroughPopup(page, "Pim");
  await page.goto("/search");
  const chart = page.getByRole("region", { name: "ชาร์ตเพลง" });
  await chart.getByRole("tab", { name: "สหรัฐฯ" }).click();
  await expect(chart.getByTestId("chart-entry")).toHaveText([/1.*Old Song.*Someone/]);
  const day = new Date(old).toLocaleDateString("th-TH", { day: "numeric", month: "short" });
  await expect(chart.getByText(`แหล่งข้อมูลไม่ตอบ แสดงชุดเมื่อ ${day}`, { exact: false })).toBeVisible();
  await redis.del(RedisKeys.chart("us"));
});
