import { setFakeDiscordUser } from "@narze/fake-discord";
import { DEFAULT_REDIS_URL, RedisKeys } from "@narze/shared";
import { expect, type Page, test } from "@playwright/test";
import Redis from "ioredis";
import { atDiscord, currentGuild, signInButton, signInHere, signInThroughPopup, signOut } from "./support";

const G_USED = "959000000000000001";
const G_VOICE = "959000000000000002";
const ploy = { id: "499900000000000193", username: "ploy", globalName: "Ploy" };
const redis = new Redis(process.env.REDIS_URL ?? DEFAULT_REDIS_URL);
const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };

const nobody = () => redis.del(RedisKeys.voiceStates(G_USED), RedisKeys.voiceStates(G_VOICE));
const joins = (guildId: string) => redis.hset(RedisKeys.voiceStates(guildId), ploy.id, "93");

/** The reason a server opened: every live region that says one. */
const reason = (page: Page) => page.getByRole("status").filter({ hasText: /^เปิด .+ เพราะ/ });
const BY_VOICE = "เปิด Voice Hall เพราะคุณอยู่ในห้องเสียงที่นั่น";
const BY_LAST = "เปิด Used Hall เพราะเป็นเซิร์ฟเวอร์ที่คุณใช้ล่าสุด";

/** Used Hall is this browser's last server, and the tab is on the signed-out root page, never reloaded since. */
async function lastUsed(page: Page): Promise<void> {
  await signInThroughPopup(page, "Ploy");
  await page.goto(`/guilds/${G_USED}`);
  await expect(currentGuild(page)).toContainText("Used Hall");
  await signOut(page);
  // No link leads there once signed out, and the address bar would reload the tab.
  await page.evaluate(() => window.history.pushState(null, "", "/"));
  await expect(page).toHaveURL("/");
  await expect(signInButton(page)).toBeVisible();
}

/** Home with its list, and still there after anything that would leave has had its time. */
async function staysHome(page: Page): Promise<void> {
  await expect(page.getByTestId("guild-row")).toHaveCount(2);
  await page.waitForTimeout(500);
  await expect(page).toHaveURL("/");
  await expect(reason(page)).toHaveCount(0);
}

test.beforeAll(async () => {
  await redis.sadd(RedisKeys.botGuilds, G_USED, G_VOICE);
});

test.beforeEach(async () => {
  await nobody();
  await setFakeDiscordUser(ploy, [
    { id: G_USED, name: "Used Hall", icon: null, owner: true },
    { id: G_VOICE, name: "Voice Hall", icon: null, owner: true },
  ]);
});

test.afterAll(async () => {
  await redis.srem(RedisKeys.botGuilds, G_USED, G_VOICE);
  await nobody();
  await redis.quit();
});

for (const [screen, size] of [
  ["desktop", DESKTOP],
  ["phone", PHONE],
] as const) {
  test(`in voice in one server: it opens, not the last used one, and says why once (#193, ${screen})`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await lastUsed(page);
    // Joined after this tab last read the list: only a fresh one knows.
    await joins(G_VOICE);
    const visited: string[] = [];
    page.on("framenavigated", (frame) => frame === page.mainFrame() && visited.push(new URL(frame.url()).pathname));
    await signInHere(page, "Ploy");
    await expect(page).toHaveURL(`/guilds/${G_VOICE}`);
    await expect(reason(page)).toHaveText(BY_VOICE);
    await expect(currentGuild(page)).toContainText("Voice Hall");
    expect(visited).not.toContain(`/guilds/${G_USED}`);
    // It leaves by itself, and a reload does not say it again.
    await expect(reason(page)).toHaveCount(0, { timeout: 8_000 });
    await page.reload();
    await expect(currentGuild(page)).toContainText("Voice Hall");
    await expect(reason(page)).toHaveCount(0);
  });

  test(`not in voice: the last used server opens and says why (#193, ${screen})`, async ({ page }) => {
    await page.setViewportSize(size);
    await lastUsed(page);
    await signInHere(page, "Ploy");
    await expect(page).toHaveURL(`/guilds/${G_USED}`);
    await expect(reason(page)).toHaveText(BY_LAST);
  });

  test(`neither: the server list, with no message (#193, ${screen})`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto("/");
    await signInHere(page, "Ploy");
    await staysHome(page);
  });
}

test("landing happens once: later visits to Home and reloads keep a phone there (#193)", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await joins(G_VOICE);
  await page.goto("/");
  await signInHere(page, "Ploy");
  await expect(page).toHaveURL(`/guilds/${G_VOICE}`);
  await page.getByRole("navigation", { name: "เมนูหลัก" }).getByRole("link", { name: "หน้าแรก" }).click();
  await expect(page).toHaveURL("/");
  await expect(reason(page)).toHaveCount(0, { timeout: 8_000 });
  await staysHome(page);
  await page.reload();
  await staysHome(page);
});

test("a later visit to the root page on a desktop leads to the current server, not to the one in voice (#186, #193)", async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  await joins(G_VOICE);
  await signInThroughPopup(page, "Ploy");
  await staysHome(page);
  await page.goto(`/guilds/${G_USED}`);
  await expect(currentGuild(page)).toContainText("Used Hall");
  await page.goto("/");
  await expect(page).toHaveURL(`/guilds/${G_USED}`);
  await expect(reason(page)).toHaveCount(0);
});

test("signing in at any other address stays there, and Home afterwards stays Home (#193)", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await joins(G_VOICE);
  for (const address of ["/search", `/guilds/${G_USED}`, `/guilds/${G_USED}/settings`]) {
    await page.goto(address);
    const list = page.waitForResponse((r) => r.url().endsWith("/api/me/guilds") && r.ok());
    await signInHere(page, "Ploy");
    await list;
    await page.waitForTimeout(500);
    await expect(page, address).toHaveURL(address);
    await expect(reason(page)).toHaveCount(0);
    await page.getByRole("navigation", { name: "เมนูหลัก" }).getByRole("link", { name: "หน้าแรก" }).click();
    await staysHome(page);
    await signOut(page);
  }
});

test("a full-page sign-in from the root page lands too, once (#193)", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.addInitScript(() => {
    window.open = () => null;
  });
  await joins(G_VOICE);
  await page.goto("/");
  await signInButton(page).click();
  await expect(page).toHaveURL(`/guilds/${G_VOICE}`, { timeout: 15_000 });
  await expect(reason(page)).toHaveText(BY_VOICE);
  await page.goto("/");
  await staysHome(page);
});

test("a popup that looks closed long before it signs in, as Discord's own pages make it, still lands (#192, #193)", async ({
  page,
}) => {
  await joins(G_VOICE);
  let release: () => void = () => {};
  const answered = new Promise<void>((r) => {
    release = r;
  });
  // Discord's opener policy cuts the popup off from this page, and the user takes a while there.
  await atDiscord(page, async (route) => {
    if (route.request().url().includes("&cut=1")) {
      await answered;
      return route.continue();
    }
    await route.fulfill({
      contentType: "text/html",
      headers: { "cross-origin-opener-policy": "same-origin-allow-popups" },
      body: "<script>location.replace(location.href + '&cut=1')</script>",
    });
  });
  await page.goto("/");
  await signInButton(page).click();
  await expect(page.getByText("รอคุณยืนยันใน Discord")).toBeVisible();
  // This page takes the popup for closed and offers the button again, with no session yet.
  await expect(signInButton(page)).toBeVisible();
  release();
  await expect(page).toHaveURL(`/guilds/${G_VOICE}`, { timeout: 15_000 });
  await expect(reason(page)).toHaveText(BY_VOICE);
});

test("in voice in two servers at once, which only a late report can say: one of them opens (#193)", async ({
  page,
}) => {
  await joins(G_USED);
  await joins(G_VOICE);
  await page.goto("/");
  await signInHere(page, "Ploy");
  await expect(page).toHaveURL(new RegExp(`/guilds/(${G_USED}|${G_VOICE})$`));
  await expect(reason(page)).toHaveCount(1);
});

test("a tab that did not start the sign-in stays where it is (#193)", async ({ page, context }) => {
  await joins(G_VOICE);
  const other = await context.newPage();
  for (const tab of [page, other]) {
    await tab.setViewportSize(PHONE);
    await tab.goto("/");
    await expect(signInButton(tab)).toBeVisible();
  }
  await signInHere(page, "Ploy");
  await expect(page).toHaveURL(`/guilds/${G_VOICE}`);
  await expect(other.getByTestId("account-name")).toHaveText("Ploy");
  await staysHome(other);
});

test("a server list that fails first still leads on once it loads (#193)", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await joins(G_VOICE);
  let fail = true;
  await page.route("**/api/me/guilds", (route) => (fail ? route.fulfill({ status: 500 }) : route.continue()));
  await page.goto("/");
  await signInHere(page, "Ploy");
  const retry = page.getByRole("main").getByRole("button", { name: "ลองอีกครั้ง" });
  await expect(retry).toBeVisible();
  // Past the socket handshake's own refetch.
  await page.waitForTimeout(1500);
  fail = false;
  await retry.click();
  await expect(page).toHaveURL(`/guilds/${G_VOICE}`);
  await expect(reason(page)).toHaveText(BY_VOICE);
});

test("the message covers neither the top bar nor the song page's own top row, and fits 320px (#193)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await joins(G_VOICE);
  await page.goto("/");
  await signInHere(page, "Ploy");
  const text = reason(page).getByText(BY_VOICE);
  await expect(text).toBeVisible();
  await page.waitForTimeout(300);
  const box = await text.boundingBox();
  expect(box?.y ?? 0).toBeGreaterThanOrEqual(60 + 52);
  expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
  expect((box?.x ?? 0) + (box?.width ?? 999)).toBeLessThanOrEqual(320);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
