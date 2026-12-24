import { setFakeDiscordUser } from "@narze/fake-discord";
import { localSupabase } from "@narze/fake-discord/supabase-local";
import {
  Channels,
  DEFAULT_REDIS_URL,
  type GuildEvent,
  GuildEventTypes,
  type PlayerSummary,
  RedisKeys,
} from "@narze/shared";
import { expect, type Page, test } from "@playwright/test";
import Redis from "ioredis";
import { AUTH_STORAGE_KEY } from "../src/lib/supabase";
import { signInButton, signInThroughPopup, signOut } from "./support";

const BACKEND = "http://localhost:4100";
const G_OWNED = "930000000000000001";
const G_MEMBER = "930000000000000002";
const G_WITHOUT_BOT = "930000000000000003";
const supabase = localSupabase();
const redis = new Redis(process.env.REDIS_URL ?? DEFAULT_REDIS_URL);

const carol = { id: "400000000000000001", username: "carol", globalName: "Carol" };
const carolGuilds = [
  { id: G_OWNED, name: "Carol home", icon: null, owner: true },
  { id: G_MEMBER, name: "Listening club", icon: null, owner: false },
  { id: G_WITHOUT_BOT, name: "Bot-free zone", icon: null, owner: false },
];

test.beforeAll(async () => {
  await redis.sadd(RedisKeys.botGuilds, G_OWNED, G_MEMBER);
  await redis.del(RedisKeys.playerSummary(G_MEMBER), RedisKeys.voiceStates(G_MEMBER));
  await setFakeDiscordUser(carol, carolGuilds);
});

test.afterAll(async () => {
  await redis.srem(RedisKeys.botGuilds, G_OWNED, G_MEMBER);
  await redis.del(RedisKeys.playerSummary(G_MEMBER));
  await redis.quit();
});

async function storedAccessToken(page: Page): Promise<string> {
  const raw = await page.evaluate((key) => window.localStorage.getItem(key), AUTH_STORAGE_KEY);
  return (JSON.parse(raw ?? "{}") as { access_token: string }).access_token;
}

test("Discord sign-in in a popup lists only Mutual Guilds, updates live, and Sign Out revokes the token", async ({
  page,
  request,
}) => {
  await signInThroughPopup(page, "Carol");
  const rows = page.getByTestId("guild-row");
  await expect(rows).toHaveCount(2);
  await expect(page.getByText("Bot-free zone")).toHaveCount(0);
  const owned = page.getByRole("main").locator(`[data-guild-id="${G_OWNED}"]`);
  const member = page.getByRole("main").locator(`[data-guild-id="${G_MEMBER}"]`);
  await expect(owned.getByTestId("guild-player")).toHaveText("ว่าง");
  await expect(member.getByTestId("guild-player")).toHaveText("ว่าง, ดูได้อย่างเดียว");

  // The Bot sets the summary, then announces it (RedisKeys.playerSummary).
  const summary: PlayerSummary = { playing: true, queueLength: 4, voiceChannelId: "55" };
  await redis.set(RedisKeys.playerSummary(G_MEMBER), JSON.stringify(summary));
  const event: GuildEvent = {
    type: GuildEventTypes.playerSummary,
    guildId: G_MEMBER,
    revision: 1,
    sequence: 1,
    ts: Date.now(),
    data: summary,
  };
  await redis.publish(Channels.guildEvents, JSON.stringify(event));
  await expect(member.getByTestId("guild-player")).toContainText("กำลังเล่น");

  const token = await storedAccessToken(page);
  expect(
    (await request.get(`${BACKEND}/api/me/guilds`, { headers: { authorization: `Bearer ${token}` } })).status(),
  ).toBe(200);
  await signOut(page);
  await expect(signInButton(page)).toBeVisible();
  // Home, where the rows were.
  // Without a reload: no link leads there once signed out.
  await page.evaluate(() => window.history.pushState(null, "", "/"));
  await expect(page).toHaveURL("/");
  await expect(signInButton(page)).toBeVisible();
  await expect(rows).toHaveCount(0);
  expect(
    (await request.get(`${BACKEND}/api/me/guilds`, { headers: { authorization: `Bearer ${token}` } })).status(),
  ).toBe(401);
});

test("with popups blocked, sign-in falls back to a full-page redirect and comes back to the same page (#192)", async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.open = () => null;
  });
  for (const address of ["/", `/guilds/${G_MEMBER}?from=link`]) {
    await page.goto(address);
    await signInButton(page).click();
    await expect(page.getByTestId("account-name")).toHaveText("Carol", { timeout: 15_000 });
    await expect(page).toHaveURL(address);
    await signOut(page);
    await expect(signInButton(page)).toBeVisible();
  }
});

test("a forged OAuth state is refused by Supabase Auth", async ({ request }) => {
  const res = await request.get(`${supabase.url}/auth/v1/callback?code=any&state=forged`, { maxRedirects: 0 });
  expect(res.status()).toBe(303);
  expect(res.headers().location).toContain("error_code=bad_oauth_state");
});

test("a callback with a code this browser did not start is rejected and stays signed out", async ({ page }) => {
  await page.goto("/auth/callback?code=forged-code");
  await expect(page.getByRole("heading", { name: "เข้าสู่ระบบไม่สำเร็จ" })).toBeVisible();
  expect(await page.evaluate((key) => window.localStorage.getItem(key), AUTH_STORAGE_KEY)).toBeNull();
});

test("a full-page sign-in that failed leads back to where it started, and never to another site (#192)", async ({
  page,
}) => {
  for (const [stored, back] of [
    ["/search?q=lemon", "http://localhost:3100/search?q=lemon"],
    ["//other.example/x", "/"],
    ["/\\other.example/x", "/"],
    ["https://other.example/x", "/"],
    ["javascript:alert(1)", "/"],
  ] as const) {
    await page.goto("/");
    await page.evaluate((path) => window.sessionStorage.setItem("narze.returnTo", path), stored);
    await page.goto("/auth/callback?error=access_denied");
    await expect(page.getByRole("link", { name: "กลับไปเข้าสู่ระบบอีกครั้ง" }), stored).toHaveAttribute("href", back);
    // Used once: a later sign-in does not go there again.
    expect(await page.evaluate(() => window.sessionStorage.getItem("narze.returnTo"))).toBeNull();
  }
});

test("a stored session that cannot be renewed right now is not shown as signed out (#207)", async ({ page }) => {
  // Supabase Auth's client keeps trying for about 25 seconds.
  test.setTimeout(90_000);
  await signInThroughPopup(page, "Carol");
  const renewal = "**/auth/v1/token?grant_type=refresh_token";
  await page.route(renewal, (route) => route.abort());
  await page.evaluate((key) => {
    const session = JSON.parse(window.localStorage.getItem(key) ?? "{}");
    window.localStorage.setItem(key, JSON.stringify({ ...session, expires_at: 1 }));
  }, AUTH_STORAGE_KEY);
  await page.reload();
  await expect(page.getByText("โหลดบัญชีของคุณไม่ได้")).toBeVisible({ timeout: 45_000 });
  await expect(signInButton(page)).toHaveCount(0);

  await page.unroute(renewal);
  await page.reload();
  await expect(page.getByTestId("account-name")).toHaveText("Carol");
});
