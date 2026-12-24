import { setFakeDiscordUser } from "@narze/fake-discord";
import { DEFAULT_REDIS_URL, RedisKeys } from "@narze/shared";
import { expect, type Locator, test } from "@playwright/test";
import Redis from "ioredis";
import { AUTH_STORAGE_KEY } from "../src/lib/supabase";
import { currentGuild, settled, signInThroughPopup, stubDiscordCdn } from "./support";

const G_ICON = "945000000000000001";
const G_PLAIN = "945000000000000002";
const G_BROKEN = "945000000000000003";
const nina = { id: "495100000000000001", username: "nina", globalName: "Nina" };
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

  const icon = page.locator(`[data-testid="guild-icon"][data-guild-id="${G_ICON}"]`);
  await expect(icon).toHaveAttribute("src", `https://cdn.discordapp.com/icons/${G_ICON}/a1b2c3.png?size=96`);
  const box = await icon.boundingBox();
  expect(box?.width).toBe(36);
  expect(box?.height).toBe(36);
  // A square with rounded corners, not a circle.
  await expect(icon).toHaveCSS("border-radius", "32%");

  const plain = page.locator(`[data-testid="guild-icon-monogram"][data-guild-id="${G_PLAIN}"]`);
  await expect(plain).toHaveText("Z");
  await expect(plain).toHaveCSS("border-radius", "32%");
  await expect(page.locator(`[data-testid="guild-icon"][data-guild-id="${G_PLAIN}"]`)).toHaveCount(0);
  await expect(page.locator(`[data-testid="guild-icon-monogram"][data-guild-id="${G_BROKEN}"]`)).toHaveText("G");
  await expect(page.locator(`[data-testid="guild-icon"][data-guild-id="${G_BROKEN}"]`)).toHaveCount(0);
  // The Bot Avatar no longer stands in for the server here.
  await expect(page.getByTestId("nav-avatar")).toHaveCount(0);
});

test("moving between pages keeps the document and the shell; only the content changes (#168)", async ({ page }) => {
  await stubDiscordCdn(page);
  await setFakeDiscordUser(nina, [{ id: G_ICON, name: "Picture Club", icon: "a1b2c3", owner: false }]);
  await signInThroughPopup(page, "Nina");
  // Nothing the page before still asks for counts as this page's.
  await page.goto("about:blank");
  let guildFetches = 0;
  page.on("request", (r) => r.url().includes("/api/me/guilds") && r.method() === "GET" && guildFetches++);
  await page.goto(`/guilds/${G_ICON}`);
  const sidebar = page.getByRole("navigation", { name: "เซิร์ฟเวอร์ของคุณ" });
  await expect(sidebar.getByRole("button", { name: /Picture Club/ })).toBeVisible();
  // The first load, and the read that follows the socket's handshake.
  await expect.poll(() => guildFetches).toBe(2);
  guildFetches = 0;

  // Marks a full document load would wipe, and a remounted sidebar would not carry.
  await page.evaluate(() => {
    (window as unknown as { __kept: number }).__kept = 1;
    (document.querySelector('nav[aria-label="เซิร์ฟเวอร์ของคุณ"]') as unknown as { __kept: number }).__kept = 1;
  });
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
  await menu.getByRole("link", { name: "ตั้งค่า", exact: true }).click();
  await page
    .getByRole("main")
    .getByRole("link", { name: /Picture Club/ })
    .click();
  await expect(page).toHaveURL(`/guilds/${G_ICON}/settings`);
  expect(await kept()).toEqual({ document: true, sidebar: true });
  expect(guildFetches).toBe(0);

  // Home, which only a phone's menu has, and its server list are links too, not document loads.
  await page.setViewportSize({ width: 800, height: 800 });
  await menu.getByRole("link", { name: "หน้าแรก" }).click();
  await expect(page).toHaveURL("/");
  await page.getByRole("link", { name: /^Picture Club/ }).click();
  await expect(page).toHaveURL(`/guilds/${G_ICON}`);
  expect((await kept()).document).toBe(true);
});

test("the server list marks the current server on every page, and follows the URL, Back included (#168 review, #186)", async ({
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
  await expect(zen).toHaveAttribute("aria-current", "true");
  await servers.getByRole("button", { name: /Picture Club/ }).click();
  await expect(page).toHaveURL(`/guilds/${G_ICON}`);
  await expect(zen).not.toHaveAttribute("aria-current");
  await page.goBack();
  await page.goBack();
  await expect(page).toHaveURL(`/guilds/${G_PLAIN}`);
  // The shell stayed mounted, and still shows where you are.
  await expect(zen).toHaveAttribute("aria-current", "true");
  await expect(servers.locator("[aria-current]")).toHaveCount(1);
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
  await expect(menu.getByRole("link")).toHaveText(["เพลง", "ค้นหา", "ที่ถูกใจ", "ประวัติ", "Nina", "ตั้งค่า"]);
  // The four pages sit above the servers, the account and Settings below them.
  const top = async (l: Locator) => (await l.boundingBox())?.y ?? 0;
  const servers = await top(menu.getByRole("button", { name: /Zen room/ }));
  expect(await top(menu.getByRole("link", { name: "ประวัติ" }))).toBeLessThan(servers);
  expect(await top(menu.getByRole("link", { name: "ตั้งค่าและบัญชี Nina" }))).toBeGreaterThan(servers);
  expect(await top(menu.getByRole("link", { name: "ตั้งค่า", exact: true }))).toBeGreaterThan(servers);
  // No bar across the top (#207).
  await expect(page.getByRole("banner")).toHaveCount(0);

  for (const [name, url] of [
    ["ค้นหา", "/search"],
    ["ที่ถูกใจ", "/library"],
    ["ประวัติ", "/sessions"],
    ["ตั้งค่า", "/settings"],
    ["เพลง", "/"],
  ] as const) {
    await menu.getByRole("link", { name, exact: true }).click();
    await expect(page).toHaveURL(url);
    await expect.poll(() => marks(menu)).toEqual([`${name}:page`]);
  }
  // The mark is visible, not only announced: a filled row in full ink.
  const song = menu.getByRole("link", { name: "เพลง" });
  const plain = menu.getByRole("link", { name: "ค้นหา" });
  const look = (l: Locator) => l.evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).color]);
  // Polled: the mark's colours take 160 ms to change over (#208).
  for (const i of [0, 1]) await expect.poll(async () => (await look(song))[i] === (await look(plain))[i]).toBe(false);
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

test("the song page in the left menu is the current server's, when it is still one of the user's (#185, #186)", async ({
  page,
}) => {
  await stubDiscordCdn(page);
  await setFakeDiscordUser(nina, TWO);
  await signInThroughPopup(page, "Nina");
  const song = page.getByRole("navigation", { name: "เมนูหลัก" }).getByRole("link", { name: "เพลง" });
  // No server opened yet: home, where one is picked.
  await expect(song).toHaveAttribute("href", "/");
  await page.goto(`/guilds/${G_PLAIN}`);
  await expect(currentGuild(page)).toContainText("Zen room");
  await page.goto("/search");
  await expect(song).toHaveAttribute("href", `/guilds/${G_PLAIN}`);
  await song.click();
  await expect(page).toHaveURL(`/guilds/${G_PLAIN}`);
  // The stored server may be one the user has left, or was never in.
  await page.evaluate(() => {
    sessionStorage.setItem("narze.currentGuild", "945000000000000999");
    localStorage.setItem("narze.lastGuild", "945000000000000999");
  });
  await page.goto("/search");
  await expect(
    page.getByRole("navigation", { name: "เซิร์ฟเวอร์ของคุณ" }).getByRole("button", { name: /Zen room/ }),
  ).toBeVisible();
  await expect(currentGuild(page)).toHaveCount(0);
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
  await page
    .getByRole("main")
    .getByRole("link", { name: /^Picture Club/ })
    .click();
  await expect(page).toHaveURL(`/guilds/${G_ICON}`);
  await expect.poll(() => marks(menu)).toEqual(["หน้าแรก:true"]);
});

test("the profile picture opens Settings, which holds the account and every server's settings (#185)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await stubDiscordCdn(page, ["gone-picture"]);
  await setFakeDiscordUser(nina, TWO);
  await signInThroughPopup(page, "Nina");
  const profile = page.getByRole("banner").getByRole("link", { name: "ตั้งค่าและบัญชี Nina" });
  await expect(profile.locator("img")).toBeVisible();
  // With a picture that no longer loads, or none, the initial stands in: there is always something to tap.
  for (const picture of ["https://cdn.discordapp.com/avatars/1/gone-picture.png", undefined]) {
    await page.evaluate(
      ([key, url]) => {
        const stored = JSON.parse(localStorage.getItem(key as string) ?? "{}");
        stored.user.user_metadata.avatar_url = url;
        localStorage.setItem(key as string, JSON.stringify(stored));
      },
      [AUTH_STORAGE_KEY, picture],
    );
    await page.reload();
    await expect(profile.getByText("N", { exact: true })).toBeVisible();
    await expect(profile.locator("img")).toHaveCount(0);
  }
  await profile.click();
  await expect(page).toHaveURL("/settings");
  await expect(profile).toHaveAttribute("aria-current", "page");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "ตั้งค่า", level: 1 })).toBeVisible();
  await expect(main.getByRole("region", { name: "บัญชี" }).getByText("Nina")).toBeVisible();
  await expect(main.getByRole("button", { name: "ออกจากระบบ" })).toBeVisible();

  const servers = main.getByRole("region", { name: "ตั้งค่าเซิร์ฟเวอร์" }).getByRole("link");
  await expect(servers).toHaveCount(2);
  await servers.filter({ hasText: "Zen room" }).click();
  await expect(page).toHaveURL(`/guilds/${G_PLAIN}/settings`);
  await expect(profile).toHaveAttribute("aria-current", "true");
});

for (const width of [320, 390, 1024, 1440]) {
  test(`every menu target is at least 44px and inside the screen at ${width}px (#185)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await stubDiscordCdn(page);
    await setFakeDiscordUser(nina, [
      ...TWO,
      { id: G_BROKEN, name: "A server with a name far too long for any menu to hold", icon: null, owner: false },
    ]);
    await signInThroughPopup(page, "Nina");
    // The longest name, in a phone's top bar too (#186).
    await page.goto(`/guilds/${G_BROKEN}`);
    const guild = currentGuild(page);
    await expect(guild).toBeVisible();
    const menu = page.getByRole("navigation", { name: "เมนูหลัก" });
    await expect(menu.getByRole("link", { name: "ค้นหา" })).toBeVisible();
    if (width > 900) await expect(menu.getByRole("button", { name: /Zen room/ })).toBeVisible();
    const targets = [
      ...(await menu.getByRole("link").all()),
      ...(await menu.getByRole("button").all()),
      // On a wide screen both are in the menu.
      ...(width > 900 ? [] : [page.getByRole("banner").getByRole("link", { name: /^ตั้งค่าและบัญชี/ }), guild]),
    ];
    expect(targets.length).toBe(width > 900 ? 9 : 6);
    for (const target of targets) {
      const box = await target.boundingBox();
      const what = `${await target.textContent()} ${JSON.stringify(box)}`;
      expect(box?.height, what).toBeGreaterThanOrEqual(44);
      expect(box?.width, what).toBeGreaterThanOrEqual(44);
      expect(box?.x, what).toBeGreaterThanOrEqual(0);
      expect((box?.x ?? 0) + (box?.width ?? 0), what).toBeLessThanOrEqual(width);
      expect((box?.y ?? 0) + (box?.height ?? 0), what).toBeLessThanOrEqual(844);
    }
  });
}

test("the columns reach both edges of a wide window, and a page's rows stay readable (#207)", async ({ page }) => {
  await stubDiscordCdn(page);
  await setFakeDiscordUser(nina, TWO);
  await signInThroughPopup(page, "Nina");
  // A server is picked: without one there is no Queue.
  await page.goto(`/guilds/${G_PLAIN}`);
  await expect(currentGuild(page)).toBeVisible();
  await page.goto("/search");
  const queue = page.locator("[data-queue-column]");
  await expect(queue).toBeVisible();
  for (const width of [1920, 2560]) {
    await page.setViewportSize({ width, height: 950 });
    const menu = await page.getByRole("navigation", { name: "เมนูหลัก" }).boundingBox();
    const column = await queue.boundingBox();
    expect(menu?.x, `menu at ${width}px`).toBeLessThanOrEqual(1);
    expect((column?.x ?? 0) + (column?.width ?? 0), `Queue at ${width}px`).toBeGreaterThanOrEqual(width - 1);
    const field = await page.locator("main").getByRole("combobox").or(page.locator("main input")).first().boundingBox();
    expect(field?.width, `rows at ${width}px`).toBeLessThanOrEqual(1360);
  }
  // Without a Queue beside it a page starts where the menu ends, as in the design.
  await page.goto("/settings");
  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toBeVisible();
  for (const width of [1440, 1920, 2560]) {
    await page.setViewportSize({ width, height: 900 });
    await settled(page);
    expect((await heading.boundingBox())?.x, `settings at ${width}px`).toBe(248);
  }
});

test("on a screen too short for the left menu it scrolls, so every server and Settings stay reachable (#185)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 915, height: 340 });
  await stubDiscordCdn(page);
  await setFakeDiscordUser(nina, TWO);
  await signInThroughPopup(page, "Nina");
  await page.goto("/search");
  const menu = page.getByRole("navigation", { name: "เมนูหลัก" });
  for (const target of [
    menu.getByRole("button", { name: /Picture Club/ }),
    menu.getByRole("button", { name: /Zen room/ }),
    menu.getByRole("link", { name: "ตั้งค่า", exact: true }),
  ]) {
    await target.scrollIntoViewIfNeeded();
    await expect(target).toBeInViewport({ ratio: 1 });
  }
});

test("the server list shows where the keyboard is (#185)", async ({ page }) => {
  await stubDiscordCdn(page);
  await setFakeDiscordUser(nina, TWO);
  await signInThroughPopup(page, "Nina");
  await page.goto("/search");
  const menu = page.getByRole("navigation", { name: "เมนูหลัก" });
  await expect(menu.getByRole("button", { name: /Picture Club/ })).toBeVisible();
  await menu.getByRole("link", { name: "ประวัติ" }).focus();
  for (const name of [/Picture Club/, /Zen room/]) {
    await page.keyboard.press("Tab");
    const row = menu.getByRole("button", { name });
    await expect(row).toBeFocused();
    await expect(row).toHaveCSS("outline-style", "solid");
  }
});

test("on a phone the bottom menu covers neither a focused row nor the end of a page (#185)", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await stubDiscordCdn(page);
  await setFakeDiscordUser(nina, TWO);
  await signInThroughPopup(page, "Nina");
  const link = page.getByTestId("guild-row").last().getByRole("link");
  await expect(link).toBeVisible();
  await page.getByTestId("page").evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  const bottom = () => link.evaluate((el) => el.getBoundingClientRect().bottom);
  // A screen just tall enough for the last row, so the menu lies over it.
  await page.setViewportSize({ width: 390, height: Math.ceil(await bottom()) + 4 });
  const top = (await page.getByRole("navigation", { name: "เมนูหลัก" }).boundingBox())?.y ?? 0;
  expect(await bottom()).toBeGreaterThan(top);
  await page.getByTestId("guild-row").first().getByRole("link").focus();
  await page.keyboard.press("Tab");
  await expect(link).toBeFocused();
  expect(await bottom()).toBeLessThanOrEqual(top);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const row = await page.getByTestId("guild-row").last().boundingBox();
  expect((row?.y ?? 0) + (row?.height ?? 0)).toBeLessThanOrEqual(top);
});
