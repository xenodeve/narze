import { setFakeDiscordUser } from "@narze/fake-discord";
import { DEFAULT_REDIS_URL, RedisKeys } from "@narze/shared";
import { expect, type Locator, test } from "@playwright/test";
import Redis from "ioredis";
import { signInThroughPopup, stubDiscordCdn } from "./support";

const G_ICON = "945000000000000001";
const G_PLAIN = "945000000000000002";
const G_BROKEN = "945000000000000003";
const nina = { id: "495000000000000001", username: "nina", globalName: "Nina" };
const TWO = [
  { id: G_ICON, name: "Picture Club", icon: "a1b2c3", owner: false },
  { id: G_PLAIN, name: "Zen room", icon: null, owner: false },
];
const redis = new Redis(process.env.REDIS_URL ?? DEFAULT_REDIS_URL);

test.beforeAll(async () => {
  await redis.sadd(RedisKeys.botGuilds, G_ICON, G_PLAIN, G_BROKEN);
});

test.afterAll(async () => {
  await redis.srem(RedisKeys.botGuilds, G_ICON, G_PLAIN, G_BROKEN);
  await redis.quit();
});

test("the sidebar shows each server's Discord icon in a rounded square; no icon, a monogram (#166)", async ({
  page,
}) => {
  // One icon the CDN cannot serve: its row falls back to the monogram, not an empty gap.
  await stubDiscordCdn(page, [G_BROKEN]);
  await setFakeDiscordUser(nina, [
    { id: G_ICON, name: "Picture Club", icon: "a1b2c3", owner: false },
    { id: G_PLAIN, name: "Zen room", icon: null, owner: false },
    { id: G_BROKEN, name: "Gone pic", icon: "dead00", owner: false },
  ]);
  await signInThroughPopup(page, "Nina");
  await page.goto("/search");

  const icon = page.locator(`[data-testid="nav-guild-icon"][data-guild-id="${G_ICON}"]`);
  await expect(icon).toHaveAttribute("src", `https://cdn.discordapp.com/icons/${G_ICON}/a1b2c3.png?size=96`);
  const box = await icon.boundingBox();
  expect(box?.width).toBe(20);
  expect(box?.height).toBe(20);
  // A square with slightly rounded corners, not a circle.
  await expect(icon).toHaveCSS("border-radius", "5px");

  const plain = page.locator(`[data-testid="nav-monogram"][data-guild-id="${G_PLAIN}"]`);
  await expect(plain).toHaveText("Z");
  await expect(plain).toHaveCSS("border-radius", "5px");
  await expect(page.locator(`[data-testid="nav-guild-icon"][data-guild-id="${G_PLAIN}"]`)).toHaveCount(0);
  await expect(page.locator(`[data-testid="nav-monogram"][data-guild-id="${G_BROKEN}"]`)).toHaveText("G");
  await expect(page.locator(`[data-testid="nav-guild-icon"][data-guild-id="${G_BROKEN}"]`)).toHaveCount(0);
  // The Bot Avatar no longer stands in for the server here.
  await expect(page.getByTestId("nav-avatar")).toHaveCount(0);
});

test("moving between pages keeps the document and the shell; only the content changes (#168)", async ({ page }) => {
  await stubDiscordCdn(page);
  await setFakeDiscordUser(nina, [{ id: G_ICON, name: "Picture Club", icon: "a1b2c3", owner: false }]);
  await signInThroughPopup(page, "Nina");
  await page.goto(`/guilds/${G_ICON}`);
  const sidebar = page.getByRole("navigation", { name: "เซิร์ฟเวอร์ของคุณ" });
  await expect(sidebar.getByRole("button", { name: /Picture Club/ })).toBeVisible();

  // Marks a full document load would wipe, and a remounted sidebar would not carry.
  await page.evaluate(() => {
    (window as unknown as { __kept: number }).__kept = 1;
    (document.querySelector('nav[aria-label="เซิร์ฟเวอร์ของคุณ"]') as unknown as { __kept: number }).__kept = 1;
  });
  let guildFetches = 0;
  page.on("request", (r) => r.url().includes("/api/me/guilds") && r.method() === "GET" && guildFetches++);
  const kept = () =>
    page.evaluate(() => ({
      document: (window as unknown as { __kept?: number }).__kept === 1,
      sidebar:
        (document.querySelector('nav[aria-label="เซิร์ฟเวอร์ของคุณ"]') as unknown as { __kept?: number } | null)?.__kept ===
        1,
    }));

  const menu = page.getByRole("navigation", { name: "เมนูหลัก" });
  await menu.getByRole("link", { name: "ค้นหา" }).click();
  await expect(page).toHaveURL("/search");
  expect(await kept()).toEqual({ document: true, sidebar: true });

  await sidebar.getByRole("button", { name: /Picture Club/ }).click();
  await expect(page).toHaveURL(`/guilds/${G_ICON}`);
  await page.getByRole("link", { name: "ตั้งค่าเซิร์ฟเวอร์" }).click();
  await expect(page).toHaveURL(`/guilds/${G_ICON}/settings`);
  expect(await kept()).toEqual({ document: true, sidebar: true });
  expect(guildFetches).toBe(0);

  // The brand and the home server list are links too, not document loads.
  await page.getByRole("link", { name: "NARZE · V7" }).click();
  await expect(page).toHaveURL("/");
  await page.getByRole("link", { name: "Picture Club", exact: true }).click();
  await expect(page).toHaveURL(`/guilds/${G_ICON}`);
  expect((await kept()).document).toBe(true);
});

test("the server list's mark follows the URL, Back included, and clears on a page under no server (#168 review, #185)", async ({
  page,
}) => {
  await stubDiscordCdn(page);
  await setFakeDiscordUser(nina, TWO);
  await signInThroughPopup(page, "Nina");
  await page.goto(`/guilds/${G_PLAIN}`);
  const servers = page.getByRole("navigation", { name: "เซิร์ฟเวอร์ของคุณ" });
  const zen = servers.getByRole("button", { name: /Zen room/ });
  await expect(zen).toHaveAttribute("aria-current", "true");

  await page.getByRole("navigation", { name: "เมนูหลัก" }).getByRole("link", { name: "ค้นหา" }).click();
  await expect(page).toHaveURL("/search");
  await expect(servers.getByRole("button", { name: /Picture Club/ })).toBeVisible();
  await expect(servers.locator("[aria-current]")).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(`/guilds/${G_PLAIN}`);
  // The shell stayed mounted, and still shows where you are.
  await expect(zen).toHaveAttribute("aria-current", "true");
});

/** The marked links of a menu, as `name:aria-current`. */
const marks = (menu: Locator) =>
  menu.getByRole("link").evaluateAll((links) =>
    links.flatMap((a) => {
      const current = a.getAttribute("aria-current");
      return current ? [`${a.textContent}:${current}`] : [];
    }),
  );

test("on a desktop each main page is one click in the left menu, and the current one is marked (#185)", async ({
  page,
}) => {
  await stubDiscordCdn(page);
  await setFakeDiscordUser(nina, TWO);
  await signInThroughPopup(page, "Nina");
  const menu = page.getByRole("navigation", { name: "เมนูหลัก" });
  await expect(menu.getByRole("link")).toHaveText(["เพลง", "ค้นหา", "ที่ถูกใจ", "ประวัติ", "ตั้งค่า"]);
  // The four pages sit above the servers, Settings below them.
  const top = async (l: Locator) => (await l.boundingBox())?.y ?? 0;
  const servers = await top(menu.getByRole("button", { name: /Zen room/ }));
  expect(await top(menu.getByRole("link", { name: "ประวัติ" }))).toBeLessThan(servers);
  expect(await top(menu.getByRole("link", { name: "ตั้งค่า" }))).toBeGreaterThan(servers);

  for (const [name, url] of [
    ["ค้นหา", "/search"],
    ["ที่ถูกใจ", "/library"],
    ["ประวัติ", "/sessions"],
    ["ตั้งค่า", "/settings"],
    ["เพลง", "/"],
  ] as const) {
    await menu.getByRole("link", { name }).click();
    await expect(page).toHaveURL(url);
    await expect.poll(() => marks(menu)).toEqual([`${name}:page`]);
  }
  // The mark is visible, not only announced: a filled row in full ink.
  const song = menu.getByRole("link", { name: "เพลง" });
  const plain = menu.getByRole("link", { name: "ค้นหา" });
  const look = (l: Locator) => l.evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).color]);
  const [on, off] = [await look(song), await look(plain)];
  expect(on[0]).not.toBe(off[0]);
  expect(on[1]).not.toBe(off[1]);
  await page.goBack();
  await expect.poll(() => marks(menu)).toEqual(["ตั้งค่า:page"]);

  // A page below a main page marks the one it belongs to.
  for (const [url, mark] of [
    ["/artist/a1", "ค้นหา:true"],
    ["/album/al2", "ค้นหา:true"],
    ["/library/none", "ที่ถูกใจ:true"],
    ["/sessions/none", "ประวัติ:true"],
    [`/guilds/${G_PLAIN}/settings`, "ตั้งค่า:true"],
    [`/guilds/${G_PLAIN}`, "เพลง:page"],
  ] as const) {
    await page.goto(url);
    await expect.poll(() => marks(menu), url).toEqual([mark]);
  }
});

test("the song page in the left menu is the last server opened, when it is still one of the user's (#185)", async ({
  page,
}) => {
  await stubDiscordCdn(page);
  await setFakeDiscordUser(nina, TWO);
  await signInThroughPopup(page, "Nina");
  const song = page.getByRole("navigation", { name: "เมนูหลัก" }).getByRole("link", { name: "เพลง" });
  // No server opened yet: home, where one is picked.
  await expect(song).toHaveAttribute("href", "/");
  await page.goto(`/guilds/${G_PLAIN}`);
  await page.goto("/search");
  await expect(song).toHaveAttribute("href", `/guilds/${G_PLAIN}`);
  await song.click();
  await expect(page).toHaveURL(`/guilds/${G_PLAIN}`);
  // The stored server may be one the user has left, or was never in.
  await page.evaluate(() => localStorage.setItem("narze.lastGuild", "945000000000000999"));
  await page.goto("/search");
  await expect(page.getByRole("button", { name: /Zen room/ })).toBeVisible();
  await expect(song).toHaveAttribute("href", "/");
});

test("on a phone each main page is one tap in the bottom menu, and a server is reached through home (#185)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await stubDiscordCdn(page);
  await setFakeDiscordUser(nina, TWO);
  await signInThroughPopup(page, "Nina");
  const menu = page.getByRole("navigation", { name: "เมนูหลัก" });
  await expect(menu).toHaveCount(1);
  await expect(menu.getByRole("link")).toHaveText(["หน้าแรก", "ค้นหา", "ที่ถูกใจ", "ประวัติ"]);
  for (const [name, url] of [
    ["ค้นหา", "/search"],
    ["ที่ถูกใจ", "/library"],
    ["ประวัติ", "/sessions"],
    ["หน้าแรก", "/"],
  ] as const) {
    await menu.getByRole("link", { name }).click();
    await expect(page).toHaveURL(url);
    await expect.poll(() => marks(menu)).toEqual([`${name}:page`]);
  }
  // No folded menu is left to open: the servers are on home.
  await expect(page.locator("details")).toHaveCount(0);
  await page.getByRole("main").getByRole("link", { name: "Picture Club", exact: true }).click();
  await expect(page).toHaveURL(`/guilds/${G_ICON}`);
  await expect.poll(() => marks(menu)).toEqual(["หน้าแรก:true"]);
});
