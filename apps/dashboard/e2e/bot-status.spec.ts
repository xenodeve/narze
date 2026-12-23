import { type ChildProcess, spawn } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, type Locator, test } from "@playwright/test";
import { BUN } from "./bun-bin";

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

test.describe("Bot status on the landing page", () => {
  let bot: ChildProcess | undefined;
  test.afterEach(async () => {
    if (bot) await stopBot(bot);
    bot = undefined;
  });

  test("home says so within 5 s of the Bot stopping, and says nothing while it is healthy (#98, #185)", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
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
    // No gap is left where it was: what follows starts at the page's own edge.
    const left = async (l: Locator) => (await l.boundingBox())?.x;
    const main = page.getByRole("main");
    expect(await left(main.getByRole("button", { name: "เข้าสู่ระบบด้วย Discord" }))).toBe(
      await left(main.getByRole("heading", { level: 1 })),
    );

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
    await expect(page.getByRole("main").getByRole("button", { name: "เข้าสู่ระบบด้วย Discord" })).toBeVisible();
    await expect(status).toBeEmpty();
    await expect(status).toContainText("ยังเชื่อมต่อ Narze ไม่ได้", { timeout: 8_000 });
  });

  test("coming back to home on the same connection still knows the Bot is offline (#185)", async ({ page }) => {
    await page.goto("/settings");
    const home = page.getByRole("link", { name: "NARZE · V7" });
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

  test("renders without horizontal overflow at 320 and 390 px in both themes", async ({ page }) => {
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      for (const scheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        await page.goto("/");
        const button = page.getByRole("banner").getByRole("button", { name: "เข้าสู่ระบบด้วย Discord" });
        await expect(button).toBeVisible();
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow, `horizontal overflow at ${width}px in ${scheme}`).toBe(0);
        const box = await button.boundingBox();
        expect((box?.x ?? 0) + (box?.width ?? 0), `the sign-in button at ${width}px`).toBeLessThanOrEqual(width);
      }
    }
  });
});
