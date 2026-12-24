import { setFakeDiscordUser } from "@narze/fake-discord";
import { Channels, DEFAULT_REDIS_URL, type PlayerCommand, PlayerCommandSchema, RedisKeys } from "@narze/shared";
import { expect, type Page, test } from "@playwright/test";
import Redis from "ioredis";
import { currentGuild, signInThroughPopup } from "./support";

const G_A = "948000000000000001";
const G_B = "948000000000000002";
const LEFT = "948000000000000999";
const ari = { id: "498500000000000001", username: "ari", globalName: "Ari" };
const TWO = [
  { id: G_A, name: "Alpha Hall", icon: null, owner: true },
  { id: G_B, name: "Beta Hall", icon: null, owner: true },
];
const url = process.env.REDIS_URL ?? DEFAULT_REDIS_URL;
const redis = new Redis(url);
const bot = new Redis(url);
const received: PlayerCommand[] = [];

test.beforeAll(async () => {
  await redis.sadd(RedisKeys.botGuilds, G_A, G_B);
  await redis.hset(RedisKeys.voiceStates(G_A), ari.id, "93");
  await redis.hset(RedisKeys.voiceStates(G_B), ari.id, "93");
  await bot.subscribe(Channels.botCommands);
  bot.on("message", (_channel, raw) => {
    const command = PlayerCommandSchema.parse(JSON.parse(raw));
    // bot:commands is shared by every spec's pages: count only this spec's servers.
    if (command.guildId !== G_A && command.guildId !== G_B) return;
    received.push(command);
    void redis.publish(Channels.botCommandResults, JSON.stringify({ id: command.id, ok: true }));
  });
});

test.afterAll(async () => {
  await redis.srem(RedisKeys.botGuilds, G_A, G_B);
  await redis.del(RedisKeys.voiceStates(G_A), RedisKeys.voiceStates(G_B));
  await bot.quit();
  await redis.quit();
});

test.beforeEach(async ({ page }) => {
  received.length = 0;
  await setFakeDiscordUser(ari, TWO);
  await signInThroughPopup(page, "Ari");
});

const name = currentGuild;

/** Adds the row below the best match, Flower: its button says "play" where nothing plays yet. */
const pressAdd = (page: Page) =>
  page
    .getByTestId("song-row")
    .getByRole("button", { name: /^(เพิ่ม|เล่น) Flower/ })
    .click();

/** Finds Flower on the Search page and adds it. */
async function addFlower(page: Page): Promise<void> {
  await page.getByRole("searchbox", { name: "ค้นหาเพลง ศิลปิน หรืออัลบั้ม" }).fill("lemon");
  await page.getByRole("tab", { name: "YouTube Music" }).click();
  await pressAdd(page);
}

const wentTo = () => received.map((c) => c.guildId);

test("two tabs on two servers each add to their own, also after a reload (#186)", async ({ page, context }) => {
  await page.goto(`/guilds/${G_A}`);
  await expect(name(page)).toContainText("Alpha Hall");
  // A new tab starts from the browser's last server.
  const inherits = await context.newPage();
  await inherits.goto("/search");
  await expect(name(inherits)).toContainText("Alpha Hall");
  const other = await context.newPage();
  await other.goto(`/guilds/${G_B}`);
  await expect(name(other)).toContainText("Beta Hall");

  // The browser's last server is Beta now; neither tab on Alpha may follow it.
  await page.goto("/search");
  await inherits.reload();
  await other.goto("/search");
  await other.reload();
  for (const [tab, server, id] of [
    [page, "Alpha Hall", G_A],
    [inherits, "Alpha Hall", G_A],
    [other, "Beta Hall", G_B],
  ] as const) {
    received.length = 0;
    await expect(name(tab)).toContainText(server);
    await addFlower(tab);
    await expect(tab.getByText(/^กำลังเล่น Flower/)).toBeVisible();
    await expect(tab.getByRole("dialog")).toHaveCount(0);
    expect(wentTo()).toEqual([id]);
  }
});

test("every page names the current server, and it changes from the top bar without leaving the page (#186)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/guilds/${G_A}`);
  await expect(name(page)).toContainText("Alpha Hall");
  for (const route of ["/", "/search", "/library", "/sessions", "/settings", `/guilds/${G_A}/settings`]) {
    await page.goto(route);
    await expect(name(page), route).toContainText("Alpha Hall");
  }
  await page.goto("/search");
  const picker = page.getByRole("dialog", { name: "เปลี่ยนเซิร์ฟเวอร์" });
  await name(page).click();
  await expect(picker.getByRole("button", { name: /Alpha Hall/ })).toHaveAttribute("aria-current", "true");
  await picker.getByRole("button", { name: /Beta Hall/ }).click();
  await expect(picker).toBeHidden();
  await expect(name(page)).toContainText("Beta Hall");
  await expect(page).toHaveURL("/search");
  await addFlower(page);
  await expect.poll(wentTo).toEqual([G_B]);

  // A server's own page follows, so what it controls is what the top bar says.
  await page.goto(`/guilds/${G_B}`);
  await name(page).click();
  await picker.getByRole("button", { name: /Alpha Hall/ }).click();
  await expect(page).toHaveURL(`/guilds/${G_A}`);
  await expect(name(page)).toContainText("Alpha Hall");
});

test("a toast names the server its song went to once that is not the current one (#207)", async ({ page }) => {
  await page.goto(`/guilds/${G_A}`);
  await expect(name(page)).toContainText("Alpha Hall");
  await page.goto("/search");
  await addFlower(page);
  await expect(page.getByText(/กำลังเล่น Flower/)).toHaveText(/^กำลังเล่น Flower/);
  await page.getByRole("button", { name: /Beta Hall/ }).click();
  await expect(name(page)).toContainText("Beta Hall");
  await expect(page.getByText(/^Alpha Hall: กำลังเล่น Flower/)).toBeVisible();
});

test("a song pressed before the server list arrives waits for it, and asks nothing (#186)", async ({ page }) => {
  await page.goto(`/guilds/${G_A}`);
  await expect(name(page)).toContainText("Alpha Hall");
  let release: () => void = () => {};
  const held = new Promise<void>((r) => {
    release = r;
  });
  await page.route("**/api/me/guilds", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/search");
  await addFlower(page);
  await page.waitForTimeout(500);
  expect(wentTo()).toEqual([]);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  release();
  await expect.poll(wentTo).toEqual([G_A]);
});

test("a remembered server the user has left is not used: the user is asked, once (#186)", async ({ page }) => {
  await page.evaluate((id) => {
    sessionStorage.setItem("narze.currentGuild", id);
    localStorage.setItem("narze.lastGuild", id);
  }, LEFT);
  await page.goto("/search");
  await addFlower(page);
  const picker = page.getByRole("dialog", { name: "เลือกเซิร์ฟเวอร์" });
  await expect(picker).toBeVisible();
  expect(wentTo()).toEqual([]);
  await picker.getByRole("button", { name: /Beta Hall/ }).click();
  await expect.poll(wentTo).toEqual([G_B]);
  await expect(name(page)).toContainText("Beta Hall");
  await expect(page.getByText(/^กำลังเล่น Flower/)).toBeVisible();
  await pressAdd(page);
  await expect.poll(wentTo).toEqual([G_B, G_B]);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("closing the question adds nothing (#186)", async ({ page }) => {
  await page.goto("/search");
  await addFlower(page);
  const picker = page.getByRole("dialog", { name: "เลือกเซิร์ฟเวอร์" });
  await picker.getByRole("button", { name: "ปิด" }).click();
  await expect(picker).toBeHidden();
  await page.waitForTimeout(500);
  expect(wentTo()).toEqual([]);
});

test("the root page is Home on a phone and leads to the current server on a desktop (#186)", async ({ page }) => {
  // None chosen yet: Home on a desktop too.
  await page.goto("/");
  await expect(page.getByTestId("guild-row")).toHaveCount(2);
  await expect(page).toHaveURL("/");
  await page.goto(`/guilds/${G_B}`);
  await expect(name(page)).toContainText("Beta Hall");
  await page.goto("/");
  await expect(page).toHaveURL(`/guilds/${G_B}`);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.getByTestId("guild-row")).toHaveCount(2);
  await expect(page).toHaveURL("/");
});

test("a server picked in the menu but overtaken by another page is the current one everywhere (#185 review, #186)", async ({
  page,
}) => {
  await page.goto(`/guilds/${G_A}`);
  await expect(name(page)).toContainText("Alpha Hall");
  await page.goto("/search");
  // Hold Beta's page, so the pick cannot arrive.
  await page.route(`**/guilds/${G_B}*`, () => {});
  const servers = page.getByRole("navigation", { name: "เซิร์ฟเวอร์ของคุณ" });
  await servers.getByRole("button", { name: /Beta Hall/ }).click();
  await page.getByRole("navigation", { name: "เมนูหลัก" }).getByRole("link", { name: "ที่ถูกใจ" }).click();
  await expect(page).toHaveURL("/library");
  await expect(servers.getByRole("button", { name: /Beta Hall/ })).toHaveAttribute("aria-current", "true");
  await expect(servers.locator("[aria-current]")).toHaveCount(1);
  await expect(name(page)).toContainText("Beta Hall");
});
