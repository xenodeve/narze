import { type ChildProcess, spawn } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setFakeDiscordUser } from "@narze/fake-discord";
import { DEFAULT_REDIS_URL, RedisKeys } from "@narze/shared";
import { expect, test } from "@playwright/test";
import Redis from "ioredis";
import { BUN } from "./bun-bin";
import { signInThroughPopup } from "./support";

const BOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../../bot");

/** Starts the real Bot process (no Discord token: heartbeat-only Connected Mode). */
function startBot(): ChildProcess {
  const bot = spawn(BUN, ["src/main.ts"], {
    cwd: BOT_DIR,
    env: { ...process.env, DISCORD_TOKEN: "", DISCORD_CLIENT_ID: "1100000000000000077" },
    stdio: "ignore",
  });
  // Surface a spawn failure (e.g. a POSIX-style BUN_BIN on Windows) instead of a silent timeout.
  bot.on("error", (error) => {
    throw new Error(`could not start the Bot with ${BUN}: ${error.message}`);
  });
  return bot;
}

function stopBot(bot: ChildProcess): Promise<void> {
  return new Promise((done) => {
    // A process killed by a signal has exitCode null and signalCode set; both mean it is gone.
    if (bot.exitCode !== null || bot.signalCode !== null) return done();
    bot.once("exit", () => done());
    bot.kill("SIGKILL");
  });
}

/** On a wide screen Home leads on to the current server, so its page says it too (#199); a phone has Home there (#207). */
test("a server's page says when the Bot is offline, and a wide one keeps no space for it otherwise", async ({
  page,
}) => {
  const G = "966000000000000901";
  const redis = new Redis(process.env.REDIS_URL ?? DEFAULT_REDIS_URL);
  await redis.sadd(RedisKeys.botGuilds, G);
  let bot: ChildProcess | undefined;
  try {
    await setFakeDiscordUser({ id: "450000000000000002", username: "bea", globalName: "Bea" }, [
      { id: G, name: "Status Hall", icon: null, owner: true },
    ]);
    await signInThroughPopup(page, "Bea");
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/guilds/${G}`);
    const status = page.getByRole("status", { name: "สถานะบอท" });
    await expect(status).toContainText("บอทออฟไลน์");

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByRole("heading", { name: "ยังไม่มีเพลงเล่น" })).toBeVisible();
    await expect(status).toContainText("บอทออฟไลน์");

    await page.setViewportSize({ width: 1440, height: 900 });
    // The wide page has a card of its own, empty for its first moment: without this, that passes for the Bot's return.
    await expect(page.getByRole("button", { name: "ซ่อนคิว" })).toBeVisible();
    await expect(status).toContainText("บอทออฟไลน์");
    bot = startBot();
    // Longer than below: the first start of the Bot in a run can take over 10 s.
    await expect(status).toBeEmpty({ timeout: 20_000 });
    // The song starts where its page does, as if the card had never been there.
    const above = await status.evaluate(
      (el) =>
        (el.nextElementSibling?.getBoundingClientRect().top ?? 0) -
        (el.parentElement?.getBoundingClientRect().top ?? 0),
    );
    expect(above).toBeCloseTo(0, 0);
  } finally {
    if (bot) await stopBot(bot);
    await redis.srem(RedisKeys.botGuilds, G);
    await redis.quit();
  }
});

test.describe("Bot status on home", () => {
  let bot: ChildProcess | undefined;
  // Home is for signed-in users: a visitor sees the sign-in page instead (#192).
  test.beforeEach(async ({ page }) => {
    await setFakeDiscordUser({ id: "450000000000000001", username: "bow", globalName: "Bow" }, []);
    await signInThroughPopup(page, "Bow");
  });
  test.afterEach(async () => {
    if (bot) await stopBot(bot);
    bot = undefined;
  });

  test("home says so within 5 s of the Bot stopping, and says nothing while it is healthy (#98, #185)", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const status = page.getByRole("status", { name: "สถานะบอท" });
    // The avatar's own canvas carries role="img" and a per-state label ("<shape> bot, <state>").
    const avatar = page.locator('canvas[role="img"]');
    await expect(status).toContainText("บอทออฟไลน์");
    await expect(avatar).toHaveAttribute("aria-label", /, sleeping$/);

    bot = startBot();
    // Still there for assistive technology to announce the next change, with nothing in it.
    await expect(status).toBeEmpty({ timeout: 10_000 });
    await expect(status).toHaveCount(1);
    await expect(avatar).toHaveCount(0);
    // No gap is left where it was.
    expect(await status.evaluate((el) => el.getBoundingClientRect().height)).toBe(0);

    await stopBot(bot);
    // #98's criterion, measured from the moment the Bot process is gone.
    await expect(status).toContainText("บอทออฟไลน์", { timeout: 5_000 });

    bot = startBot();
    await expect(status).toBeEmpty({ timeout: 10_000 });
  });

  test("when the Backend cannot be reached at all, home says so after a moment, not at once (#185)", async ({
    page,
  }) => {
    await page.route("**/socket.io/**", (route) => route.abort());
    await page.routeWebSocket(/socket\.io/, (ws) => ws.close());
    await page.goto("/");
    const status = page.getByRole("status", { name: "สถานะบอท" });
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
    await expect(status).toBeEmpty();
    await expect(status).toContainText("ยังเชื่อมต่อ Narze ไม่ได้", { timeout: 8_000 });
  });

  test("coming back to home on the same connection still knows the Bot is offline (#185)", async ({ page }) => {
    await page.goto("/settings");
    // With no server, the song page's link is the way home.
    const home = page.getByRole("navigation", { name: "เมนูหลัก" }).getByRole("link", { name: "เพลง" });
    const status = page.getByRole("status", { name: "สถานะบอท" });
    await home.click();
    await expect(status).toContainText("บอทออฟไลน์");
    // The Backend sends the status once per connection; this visit gets no message of its own.
    await page.goBack();
    await expect(page).toHaveURL("/settings");
    await home.click();
    await expect(page).toHaveURL("/");
    await expect(status).toContainText("บอทออฟไลน์");
  });
});
