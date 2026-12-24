import { setFakeDiscordUser } from "@narze/fake-discord";
import { DEFAULT_REDIS_URL, RedisKeys } from "@narze/shared";
import { expect, type Page, type Response, test } from "@playwright/test";
import Redis from "ioredis";
import { ART_ROWS } from "../src/lib/art";
import { AUTH_STORAGE_KEY } from "../src/lib/supabase";
import { RECORD, started } from "./recorder";
import { atDiscord, refused, setArt, signInButton, signInThroughPopup, signOut, undecided } from "./support";

const G = "951000000000000001";
const may = { id: "481000000000000001", username: "may", globalName: "May" };
const mayGuilds = [{ id: G, name: "Link Room", icon: null, owner: true }];
const redis = new Redis(process.env.REDIS_URL ?? DEFAULT_REDIS_URL);

test.beforeAll(async () => {
  await redis.sadd(RedisKeys.botGuilds, G);
  await redis.del(RedisKeys.playerState(G), RedisKeys.playerSummary(G));
});

test.afterAll(async () => {
  await redis.srem(RedisKeys.botGuilds, G);
  await redis.quit();
});

test.beforeEach(async () => {
  await setFakeDiscordUser(may, mayGuilds);
});

const waiting = (page: Page) => page.getByRole("status").filter({ hasText: "รอคุณยืนยันใน Discord" });
const failure = (page: Page) => page.getByText("เข้าสู่ระบบไม่สำเร็จ");
const storedSession = (page: Page) => page.evaluate((key) => window.localStorage.getItem(key), AUTH_STORAGE_KEY);

/** Presses the sign-in button and returns the popup, once the page says it is waiting. */
async function startSignIn(page: Page, button = signInButton(page)): Promise<Page> {
  const popup = page.waitForEvent("popup");
  await button.click();
  await expect(waiting(page)).toBeVisible();
  return popup;
}

test("signed out, every page is the sign-in page at its own address, with one button (#192)", async ({ page }) => {
  for (const address of [
    "/",
    "/search",
    "/library",
    "/sessions",
    "/settings",
    "/admin",
    `/guilds/${G}`,
    `/guilds/${G}/settings`,
  ]) {
    await page.goto(address);
    await expect(signInButton(page), address).toBeVisible();
    await expect(page.getByRole("button", { name: /เข้าสู่ระบบ/ }), address).toHaveCount(1);
    await expect(page.getByRole("heading", { level: 1 }), address).toHaveCount(1);
    await expect(page).toHaveURL(address);
  }
  // What Narze receives is said before the button is pressed.
  await expect(page.getByText(/Narze จะเห็นชื่อ รูปโปรไฟล์ อีเมล และรายชื่อเซิร์ฟเวอร์ของคุณ/)).toBeVisible();
});

test("home is not in the page a visitor first receives, so it never flashes before the sign-in page (#192)", async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/");
  await expect(page.getByRole("main")).toBeAttached();
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(0);
  await context.close();
});

test("the pictures: two rows of eight squares, each with its own crop (#192)", async ({ page }) => {
  await setArt(page, true);
  await page.goto("/");
  const rows = page.getByTestId("art-row");
  await expect(rows).toHaveCount(2);
  for (const [i, pictures] of ART_ROWS.entries()) {
    const tiles = await rows
      .nth(i)
      .locator("img")
      .evaluateAll((all) =>
        all.map((img) => ({
          src: img.getAttribute("src"),
          crop: getComputedStyle(img).objectPosition,
          square: Math.abs(img.getBoundingClientRect().width - img.getBoundingClientRect().height) < 0.5,
        })),
      );
    const once = pictures.map(({ src, y }) => ({ src, crop: `50% ${y}%`, square: true }));
    expect(tiles).toEqual([...once, ...once, ...once]);
  }
  expect(new Set(ART_ROWS.flat().map((p) => p.src)).size).toBe(16);
  // The Bot Avatar stands in only when there are no pictures.
  await expect(page.locator('canvas[role="img"]')).toHaveCount(0);
});

test("the rows drift in opposite directions with no gap at any width, at any moment of the loop (#192)", async ({
  page,
}) => {
  await setArt(page, true);
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [1440, 900],
    [2560, 1440],
    // Wide and short: the tiles are sized by the width here, not the height.
    [2560, 600],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await expect(page.getByTestId("art-row")).toHaveCount(2);
    const seen = await page.getByTestId("art-row").evaluateAll((rows) =>
      rows.map((row) => {
        const drift = row.getAnimations()[0];
        if (!drift) return null;
        drift.pause();
        const turn = Number(drift.effect?.getComputedTiming().duration);
        return [0, 0.25, 0.5, 0.75, 0.999].map((at) => {
          drift.currentTime = turn * at;
          return {
            left: row.firstElementChild?.getBoundingClientRect().left ?? Number.NaN,
            right: row.lastElementChild?.getBoundingClientRect().right ?? Number.NaN,
          };
        });
      }),
    );
    for (const row of seen) {
      for (const { left, right } of row ?? [{ left: Number.NaN, right: Number.NaN }]) {
        expect(left, `left edge at ${width}px`).toBeLessThanOrEqual(0.5);
        expect(right, `right edge at ${width}px`).toBeGreaterThanOrEqual(width - 0.5);
      }
    }
    const moved = seen.map((row) => Math.sign((row?.[1]?.left ?? 0) - (row?.[0]?.left ?? 0)));
    expect(moved).toEqual([-1, 1]);
  }
});

test("a button stops the pictures, and pointing at them pauses them (#192)", async ({ page }) => {
  await setArt(page, true);
  await page.goto("/");
  const states = () =>
    page.getByTestId("art-row").evaluateAll((rows) => rows.map((r) => getComputedStyle(r).animationPlayState));
  await expect.poll(states).toEqual(["running", "running"]);

  const stop = page.getByRole("button", { name: "หยุดภาพเคลื่อนไหว" });
  const box = await stop.boundingBox();
  expect(box?.width).toBeGreaterThanOrEqual(44);
  expect(box?.height).toBeGreaterThanOrEqual(44);
  await stop.click();
  expect(await states()).toEqual(["paused", "paused"]);
  await page.getByRole("button", { name: "เล่นภาพเคลื่อนไหว" }).click();
  expect(await states()).toEqual(["running", "running"]);

  const rows = await page.getByTestId("art-rows").boundingBox();
  await page.mouse.move(200, (rows?.y ?? 0) + 40);
  expect(await states()).toEqual(["paused", "paused"]);
  await page.mouse.move(200, (rows?.y ?? 0) + (rows?.height ?? 0) + 60);
  expect(await states()).toEqual(["running", "running"]);
});

test("with reduced motion the pictures are still, and there is no stop button (#192)", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await setArt(page, true);
  await page.goto("/");
  await expect(page.getByTestId("art-row")).toHaveCount(2);
  expect(await page.getByTestId("art-row").evaluateAll((rows) => rows.flatMap((r) => r.getAnimations()).length)).toBe(
    0,
  );
  await expect(page.getByRole("button", { name: "หยุดภาพเคลื่อนไหว" })).toBeHidden();
});

test("without the pictures the Bot Avatar shows, and no picture is asked for (#192)", async ({ page }) => {
  const asked: string[] = [];
  const errors: string[] = [];
  page.on("request", (r) => r.url().includes("/art/") && asked.push(r.url()));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await setArt(page, false);
  await page.goto("/");
  const avatar = page.locator('canvas[role="img"]');
  await expect(avatar).toHaveAttribute("aria-label", /, idle$/);
  await expect(page.getByRole("main").locator("img")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "หยุดภาพเคลื่อนไหว" })).toHaveCount(0);

  // Its pose follows the sign-in.
  await atDiscord(page, undecided);
  await startSignIn(page);
  await expect(avatar).toHaveAttribute("aria-label", /, working$/);
  await page.getByRole("button", { name: "ยกเลิก" }).click();
  await atDiscord(page, refused);
  await signInButton(page).click();
  await expect(failure(page)).toBeVisible();
  await expect(avatar).toHaveAttribute("aria-label", /, sleeping$/);
  expect(asked).toEqual([]);
  expect(errors).toEqual([]);
});

test("a picture that is gone after the build gives way to the Bot Avatar (#192)", async ({ page }) => {
  await setArt(page, true);
  await page.route("**/art/art-05.jpg", (route) => route.fulfill({ status: 404 }));
  await page.goto("/");
  await expect(page.locator('canvas[role="img"]')).toBeVisible();
  await expect(page.getByTestId("art-row")).toHaveCount(0);
});

test("while Discord waits the page says so, and cancel closes the popup and offers the button again (#192)", async ({
  page,
}) => {
  await atDiscord(page, undecided);
  await page.addInitScript(RECORD);
  await page.goto("/");
  await started(page);
  const popup = await startSignIn(page);
  await expect(signInButton(page)).toHaveCount(0);
  const cancel = page.getByRole("button", { name: "ยกเลิก" });
  await expect(cancel).toBeFocused();
  // The button and its words fade to the next ones as one box, once a step (#208).
  const fades = async () => (await started(page)).filter(([what]) => what === "script").length;
  expect(await fades()).toBe(1);

  const closed = popup.waitForEvent("close");
  await cancel.press("Enter");
  await closed;
  await expect(signInButton(page)).toBeFocused();
  await expect(failure(page)).toHaveCount(0);
  expect(await fades()).toBe(1);

  // A cancelled attempt does not spoil the next one.
  await page.context().unroute("**/auth/v1/authorize**");
  await signInButton(page).click();
  await expect(page.getByTestId("account-name")).toHaveText("May");
});

test("closing the popup by hand is a cancel, not a failure (#192)", async ({ page }) => {
  await atDiscord(page, undecided);
  await page.goto("/");
  const popup = await startSignIn(page);
  await popup.close();
  await expect(signInButton(page)).toBeFocused();
  await expect(failure(page)).toHaveCount(0);
});

test("refused in Discord: the page the visitor is on says it failed, and trying again works (#192)", async ({
  page,
}) => {
  await atDiscord(page, refused);
  await page.goto("/");
  const popup = page.waitForEvent("popup");
  await signInButton(page).click();
  await (await popup).waitForEvent("close");
  await expect(failure(page)).toBeVisible();

  await page.context().unroute("**/auth/v1/authorize**");
  const retry = page.getByRole("button", { name: "ลองเข้าสู่ระบบอีกครั้ง" });
  await expect(retry).toBeFocused();
  await retry.click();
  await expect(page.getByTestId("account-name")).toHaveText("May");
});

test("when the server list cannot be read the sign-in fails, and leaves no session behind (#192)", async ({ page }) => {
  await setFakeDiscordUser(may, mayGuilds, { guildsStatus: 500 });
  await page.goto("/");
  await signInButton(page).click();
  await expect(failure(page)).toBeVisible();
  expect(await storedSession(page)).toBeNull();

  await setFakeDiscordUser(may, mayGuilds);
  await page.getByRole("button", { name: "ลองเข้าสู่ระบบอีกครั้ง" }).click();
  await expect(page.getByTestId("account-name")).toHaveText("May");
  await expect(page.getByTestId("guild-row")).toHaveCount(1);
});

test("the page waits for the whole sign-in, not only for the session, and cancelling late leaves none (#192)", async ({
  page,
}) => {
  // Signed in and out once: this tab now has the client that hears the popup's session at once.
  await signInThroughPopup(page, "May");
  await signOut(page);
  await expect(signInButton(page)).toBeVisible();

  let release: () => void = () => {};
  const held = new Promise<void>((r) => {
    release = r;
  });
  await page.context().route("**/api/me/sync", async (route) => {
    await held;
    await route.continue().catch(() => {});
  });
  const syncing = page.context().waitForEvent("request", (r) => r.url().endsWith("/api/me/sync"));
  await startSignIn(page);
  await syncing;
  await expect.poll(() => storedSession(page)).not.toBeNull();
  await expect(waiting(page)).toBeVisible();
  await expect(page.getByTestId("account-name")).toHaveCount(0);

  await page.getByRole("button", { name: "ยกเลิก" }).click();
  await expect(signInButton(page)).toBeVisible();
  await expect.poll(() => storedSession(page)).toBeNull();
  release();
  await page.reload();
  await expect(signInButton(page)).toBeVisible();
});

test("signing in from a server's link stays on that server (#192)", async ({ page }) => {
  await page.goto(`/guilds/${G}`);
  await signInButton(page).click();
  await expect(page.getByTestId("account-name")).toHaveText("May");
  await expect(page.getByRole("heading", { name: "ยังไม่มีเพลงเล่น" })).toBeVisible();
  await expect(page).toHaveURL(`/guilds/${G}`);
});

test("a popup that Discord's own pages cut off from this one still signs this page in (#192)", async ({ page }) => {
  // Discord's login page answers with this opener policy; the browser then drops window.opener for good.
  await atDiscord(page, (route) =>
    route.request().url().includes("&cut=1")
      ? route.continue()
      : route.fulfill({
          contentType: "text/html",
          headers: { "cross-origin-opener-policy": "same-origin-allow-popups" },
          body: "<script>location.replace(location.href + '&cut=1')</script>",
        }),
  );
  await page.goto("/");
  await signInButton(page).click();
  await expect(page.getByTestId("account-name")).toHaveText("May", { timeout: 15_000 });
});

test("the sign-in page fits: nothing sideways, the button on screen, targets of 44px (#192)", async ({ page }) => {
  test.setTimeout(120_000);
  const wrong: string[] = [];
  for (const art of [true, false]) {
    await setArt(page, art);
    for (const [width, height] of [
      [320, 568],
      [390, 844],
      [1024, 768],
      [1440, 900],
      [2560, 1440],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.goto("/");
      const button = signInButton(page);
      await expect(button).toBeVisible();
      const where = `${width}x${height} ${art ? "with" : "without"} pictures`;
      const over = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      if (over > 0) wrong.push(`${where}: ${over}px sideways`);
      const box = await button.boundingBox();
      if (!box || box.y + box.height > height || box.x + box.width > width) wrong.push(`${where}: button off screen`);
      const small = await page
        .getByRole("main")
        .getByRole("button")
        .evaluateAll((all) => all.filter((b) => b.getBoundingClientRect().height < 44).length);
      if (small > 0) wrong.push(`${where}: ${small} small targets`);
    }
  }
  expect(wrong).toEqual([]);
});

test("signing out while Supabase Auth cannot be reached still leaves no session here (#185, #192)", async ({
  page,
}) => {
  await signInThroughPopup(page, "May");
  await page.route("**/auth/v1/logout**", (route) => route.abort());
  await signOut(page);
  expect(await storedSession(page)).toBeNull();
  await page.reload();
  await expect(signInButton(page)).toBeVisible();
});

test("signed in, but the account's code cannot be loaded: the page says so and can be tried again (#192)", async ({
  page,
}) => {
  await signInThroughPopup(page, "May");
  // From the network every time, so the scripts can be read and one of them cut off.
  await page.route("**/_next/static/**/*.js*", (route) => route.continue());
  const scripts: Response[] = [];
  page.on("response", (response) => {
    if (response.request().resourceType() === "script") scripts.push(response);
  });
  await page.reload({ waitUntil: "networkidle" });
  const auth: string[] = [];
  for (const script of scripts) if ((await script.text()).includes("grant_type=refresh_token")) auth.push(script.url());
  expect(auth).toHaveLength(1);
  await page.route(auth[0] ?? "", (route) => route.abort());
  await page.reload();
  const main = page.getByRole("main");
  await expect(main.getByRole("alert")).toContainText("โหลดบัญชีของคุณไม่ได้");
  await expect(signInButton(page)).toHaveCount(0);
  expect(await storedSession(page)).not.toBeNull();
  await page.unroute(auth[0] ?? "");
  await main.getByRole("button", { name: "ลองอีกครั้ง" }).click();
  await expect(page.getByTestId("account-name")).toHaveText("May");
  await expect(main.getByRole("alert")).toHaveCount(0);
});
