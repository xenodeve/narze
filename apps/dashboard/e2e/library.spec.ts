import { setFakeDiscordUser } from "@narze/fake-discord";
import { Channels, DEFAULT_REDIS_URL, PlayerCommandSchema, RedisKeys } from "@narze/shared";
import { expect, type Page, test } from "@playwright/test";
import Redis from "ioredis";
import { RECORD, started } from "./recorder";
import { currentGuild, moving, signInHere, signInThroughPopup, signOut } from "./support";

const G_LIB = "939000000000000001";
const wen = { id: "490000000000000107", username: "wen107", globalName: "Wen" };
const kai = { id: "490000000000000108", username: "kai107", globalName: "Kai" };
const PLAYLIST_URL = "https://www.youtube.com/playlist?list=PLE2E";
const url = process.env.REDIS_URL ?? DEFAULT_REDIS_URL;
const redis = new Redis(url);
const bot = new Redis(url);
const received: unknown[] = [];

test.beforeAll(async () => {
  await redis.sadd(RedisKeys.botGuilds, G_LIB);
  await redis.hset(RedisKeys.voiceStates(G_LIB), wen.id, "93");
  await bot.subscribe(Channels.botCommands);
  bot.on("message", (_c, raw) => {
    const command = PlayerCommandSchema.parse(JSON.parse(raw));
    // bot:commands is shared by every spec's pages: count only this spec's server.
    if (command.guildId !== G_LIB) return;
    received.push(command);
    void redis.publish(Channels.botCommandResults, JSON.stringify({ id: command.id, ok: true }));
  });
});

test.afterAll(async () => {
  await redis.srem(RedisKeys.botGuilds, G_LIB);
  await redis.del(RedisKeys.voiceStates(G_LIB));
  await bot.quit();
  await redis.quit();
});

test("import a playlist, rename it (another tab follows), play it all, then delete it (#107)", async ({
  page,
  context,
}) => {
  await setFakeDiscordUser(wen, [{ id: G_LIB, name: "Library Club", icon: null, owner: false }]);
  await signInThroughPopup(page, "Wen");
  await page.goto("/library");

  await page.getByRole("button", { name: "นำเข้า Playlist" }).click();
  const dialog = page.getByRole("dialog", { name: "นำเข้า Playlist" });
  await dialog.getByLabel("ลิงก์ Playlist ของ Spotify หรือ YouTube").fill(PLAYLIST_URL);
  // Save says why it waits until there is a preview (#176).
  await expect(dialog.getByText("ดูตัวอย่างก่อน แล้วจึงบันทึกได้")).toBeVisible();
  // Enter in the link previews it: the link is a form (#176).
  await dialog.getByLabel("ลิงก์ Playlist ของ Spotify หรือ YouTube").press("Enter");
  await expect(dialog.getByText("E2E Mix")).toBeVisible();
  await expect(dialog.getByText("2 เพลง")).toBeVisible();
  await dialog.getByLabel("ชื่อ").fill("My Import");
  await dialog.getByRole("button", { name: "บันทึก" }).click();

  await page.getByRole("link", { name: /My Import/ }).click();
  await expect(page.getByRole("heading", { name: "My Import", level: 1 })).toBeVisible();
  await expect(page.getByTestId("library-track")).toHaveText([/Lemon/, /Idol/]);

  const other = await context.newPage();
  await other.goto(page.url());
  await page.getByRole("button", { name: "เปลี่ยนชื่อ" }).click();
  await page.getByLabel("ชื่อ Playlist").fill("Renamed Mix");
  await page.getByRole("button", { name: "บันทึกชื่อ" }).click();
  await expect(other.getByRole("heading", { name: "Renamed Mix", level: 1 })).toBeVisible({ timeout: 2000 });

  // Track edits: reorder, then remove one; the other tab follows both.
  await page.getByRole("button", { name: "เลื่อน Idol ขึ้น" }).click();
  await expect(other.getByTestId("library-track")).toHaveText([/Idol/, /Lemon/], { timeout: 2000 });
  await page.getByRole("button", { name: "ลบ Idol ออกจาก Playlist" }).click();
  await expect(other.getByTestId("library-track")).toHaveText([/Lemon/], { timeout: 2000 });

  await page.getByRole("button", { name: "เล่นทั้งหมด" }).click();
  await page
    .getByRole("dialog", { name: "เลือกเซิร์ฟเวอร์" })
    .getByRole("button", { name: /Library Club/ })
    .click();
  await expect.poll(() => received.length).toBeGreaterThan(0);
  expect(received.at(-1)).toMatchObject({ guildId: G_LIB, command: { action: "play", query: PLAYLIST_URL } });

  // This playlist, by its id: an earlier run that failed may have left one with the same name.
  const href = new URL(page.url()).pathname;
  await page.getByRole("button", { name: "ลบ Playlist" }).click();
  await page.getByRole("dialog", { name: "ลบ Playlist นี้?" }).getByRole("button", { name: "ลบ" }).click();
  await expect(page).toHaveURL("/library");
  await expect(page.locator(`a[href="${href}"]`)).toHaveCount(0);
});

test("liking a track puts it in Liked; unliking takes it out (#107, AC4)", async ({ page }) => {
  await setFakeDiscordUser(wen, [{ id: G_LIB, name: "Library Club", icon: null, owner: false }]);
  await signInThroughPopup(page, "Wen");
  await page.goto(`/guilds/${G_LIB}`);
  await expect(currentGuild(page)).toContainText("Library Club");
  await page.goto("/artist/a1");
  const heart = page.getByRole("button", { name: "ถูกใจ Idol" });
  await heart.click();
  await expect(heart).toHaveAttribute("aria-pressed", "true");

  // The Liked page's old address leads to it (#185).
  const old = await page.request.get("/library/liked", { maxRedirects: 0 });
  expect([old.status(), old.headers().location]).toEqual([307, "/library"]);
  await page.goto("/library/liked");
  await expect(page).toHaveURL("/library");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("เพลงที่ถูกใจ");
  await expect(page.getByTestId("library-track")).toHaveText([/Idol/]);
  // Liked songs first, then the playlists, which have a link to them above a long list.
  const songs = await page.getByTestId("library-track").boundingBox();
  const playlists = page.getByRole("region", { name: "Playlist" });
  expect((await playlists.boundingBox())?.y ?? 0).toBeGreaterThan(songs?.y ?? 0);
  await expect(playlists.getByRole("button", { name: "สร้าง Playlist" })).toBeVisible();
  await expect(page.getByRole("link", { name: "ไปที่ Playlist" })).toHaveAttribute("href", "#playlists");

  // A liked song plays from here, in the Current Guild, with nothing to choose (#186).
  const before = received.length;
  await page.getByRole("button", { name: "เล่น Idol" }).click();
  await expect(page.getByText("กำลังเล่น Idol")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(received.slice(before)).toEqual([expect.objectContaining({ guildId: G_LIB })]);
  // The row goes at once; the test may not end before the server has it, or the like is still there for the next one.
  const stored = page.waitForResponse((res) => res.request().method() === "DELETE" && res.url().includes("/likes?"));
  await page.getByRole("button", { name: "ถูกใจ Idol" }).click();
  await expect(page.getByTestId("library-track")).toHaveCount(0);
  expect((await stored).ok()).toBe(true);
});

test("liked songs that cannot load say so, and a retry brings them (#185)", async ({ page }) => {
  await setFakeDiscordUser(wen, [{ id: G_LIB, name: "Library Club", icon: null, owner: false }]);
  await signInThroughPopup(page, "Wen");
  let fail = true;
  await page.route("**/api/library/likes", (route) => (fail ? route.fulfill({ status: 503 }) : route.continue()));
  await page.goto("/library");
  const main = page.getByRole("main");
  await expect(main.getByText("โหลดเพลงที่ถูกใจไม่ได้")).toBeVisible();
  // Past the socket handshake's own refetch (still failing), so only the button can recover it.
  await page.waitForTimeout(1500);
  fail = false;
  await main.getByRole("button", { name: "ลองอีกครั้ง" }).click();
  await expect(main.getByText("โหลดเพลงที่ถูกใจไม่ได้")).toHaveCount(0);
  await expect(main.getByRole("status", { name: "กำลังโหลดเพลงที่ถูกใจ" })).toHaveCount(0);
});

const songs = ["Lemon", "Idol", "Flower", "Yoru"].map((title, i) => ({
  title,
  artist: "Narze Test",
  duration: 200_000,
  thumbnail: null,
  uri: `https://music.example.test/${title}`,
  likedAt: new Date(Date.now() - i * 60_000).toISOString(),
}));

test("an unliked song leaves the list and the ones under it glide up, the playlists with them (#208)", async ({
  page,
}) => {
  await setFakeDiscordUser(wen, [{ id: G_LIB, name: "Library Club", icon: null, owner: false }]);
  await signInThroughPopup(page, "Wen");
  await page.route("**/api/library/likes", (route) => route.fulfill({ json: songs }));
  await page.route("**/api/library/likes?**", (route) => route.fulfill({ json: {} }));
  await page.addInitScript(RECORD);
  await page.goto("/library");
  const rows = page.getByTestId("library-track");
  await expect(rows).toHaveCount(4);
  await expect(page.getByRole("status", { name: "กำลังโหลด Playlist" })).toHaveCount(0);
  const glides = async () => (await started(page)).filter(([what]) => what === "script").map(([, where]) => where);
  await page.waitForTimeout(500);
  expect(
    (await glides()).filter((where) => where === "library-track"),
    "on load",
  ).toEqual([]);

  const heart = (title: string) => rows.filter({ hasText: title }).getByRole("button", { name: `ถูกใจ ${title}` });
  const third = await rows.nth(2).boundingBox();
  await heart("Lemon").click();
  await expect(rows).toHaveText([/Idol/, /Flower/, /Yoru/]);
  expect((await glides()).filter((where) => where === "library-track")).toHaveLength(3);
  // Another one before they have arrived.
  await heart("Idol").click();
  await expect(rows).toHaveText([/Flower/, /Yoru/]);
  await expect.poll(async () => (await moving(page)).filter(([, where]) => where === "library-track")).toEqual([]);
  expect((await rows.nth(1).boundingBox())?.y).toBeCloseTo((third?.y ?? 0) - 64, 0);
  await glides();

  await page.emulateMedia({ reducedMotion: "reduce" });
  await heart("Flower").click();
  await expect(rows).toHaveText([/Yoru/]);
  expect(await glides()).toEqual([]);
});

test("a playlist's song glides one step, and the keyboard stays on its button (#208)", async ({ page }) => {
  await setFakeDiscordUser(wen, [{ id: G_LIB, name: "Library Club", icon: null, owner: false }]);
  await signInThroughPopup(page, "Wen");
  // One song twice: each keeps its own row.
  const list = {
    id: "p1",
    name: "Four Songs",
    description: null,
    thumbnail: null,
    sourcePlatform: null,
    sourceUrl: null,
    updatedAt: new Date().toISOString(),
    tracks: [...songs.slice(0, 3), songs[0]],
  };
  await page.route("**/api/library/playlists/p1", async (route) => {
    if (route.request().method() === "PUT") Object.assign(list, route.request().postDataJSON());
    await route.fulfill({ json: list });
  });
  await page.addInitScript(RECORD);
  await page.goto("/library/p1");
  const rows = page.getByTestId("library-track");
  await expect(rows).toHaveText([/Lemon/, /Idol/, /Flower/, /Lemon/]);
  const glides = async () =>
    (await started(page)).filter(([what, where]) => what === "script" && where === "library-track").length;
  expect(await glides(), "on load").toBe(0);

  const down = page.getByRole("button", { name: "เลื่อน Idol ลง" });
  await down.focus();
  await down.press("Enter");
  await expect(rows).toHaveText([/Lemon/, /Flower/, /Idol/, /Lemon/]);
  expect(await glides()).toBe(2);
  await expect(down).toBeFocused();
  // At the end its arrow down is off: the one up has the keyboard.
  await down.press("Enter");
  await expect(rows).toHaveText([/Lemon/, /Flower/, /Lemon/, /Idol/]);
  await expect(page.getByRole("button", { name: "เลื่อน Idol ขึ้น" })).toBeFocused();
  await started(page);
  await page.getByRole("button", { name: "ลบ Flower ออกจาก Playlist" }).click();
  await expect(rows).toHaveText([/Lemon/, /Lemon/, /Idol/]);
  expect(await glides()).toBe(2);
});

test("a playlist made in the app starts empty; with no source playlist, play-all is off (#107)", async ({ page }) => {
  await setFakeDiscordUser(wen, [{ id: G_LIB, name: "Library Club", icon: null, owner: false }]);
  await signInThroughPopup(page, "Wen");
  await page.goto("/library");
  await page.getByRole("button", { name: "สร้าง Playlist" }).click();
  const dialog = page.getByRole("dialog", { name: "สร้าง Playlist" });
  await dialog.getByLabel("ชื่อ").fill("Made Here");
  await dialog.getByRole("button", { name: "สร้าง" }).click();
  await page.getByRole("link", { name: /Made Here/ }).click();
  await expect(page.getByRole("heading", { name: "Made Here", level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: "เล่นทั้งหมด" })).toBeDisabled();
  await page.getByRole("button", { name: "ลบ Playlist" }).click();
  await page.getByRole("dialog", { name: "ลบ Playlist นี้?" }).getByRole("button", { name: "ลบ" }).click();
  await expect(page).toHaveURL("/library");
});

test("another user signing in on the same tab never sees the last user's likes (#107)", async ({ page }) => {
  const heart = page.getByRole("button", { name: "ถูกใจ Idol" });
  await setFakeDiscordUser(kai, []);
  await signInThroughPopup(page, "Kai");
  await page.goto("/search");
  const find = async () => {
    await page.getByRole("searchbox", { name: "ค้นหาเพลง ศิลปิน หรืออัลบั้ม" }).fill("yoasobi");
    await page.getByTestId("top-result").getByRole("link", { name: "YOASOBI" }).click();
  };
  await find();
  // Kai may have liked it in an earlier run, which shows a moment after the page.
  await expect(async () => {
    if ((await heart.getAttribute("aria-pressed")) !== "true") await heart.click();
    await expect(heart).toHaveAttribute("aria-pressed", "true", { timeout: 1000 });
  }).toPass();

  // Same tab, no reload: sign out, then Wen (who has not liked Idol) signs in.
  await signOut(page);
  await setFakeDiscordUser(wen, []);
  await signInHere(page, "Wen");
  await page.getByRole("navigation", { name: "เมนูหลัก" }).getByRole("link", { name: "ค้นหา" }).click();
  await find();
  await expect(heart).toHaveAttribute("aria-pressed", "false");
});

test("without Spotify the import says Spotify is coming soon and refuses a Spotify link (#157)", async ({ page }) => {
  await page.route("**/api/sources", (route) => route.fulfill({ json: { spotify: false, soundcloud: false } }));
  await setFakeDiscordUser({ id: "460000000000000157", username: "soon157", globalName: "Soon" }, []);
  await signInThroughPopup(page, "Soon");
  await page.goto("/library");
  await page.getByRole("button", { name: "นำเข้า Playlist" }).click();
  const dialog = page.getByRole("dialog", { name: "นำเข้า Playlist" });
  await expect(dialog).toContainText("Spotify รองรับเร็ว ๆ นี้");
  await dialog.getByRole("textbox").first().fill("https://open.spotify.com/playlist/PLX");
  await dialog
    .getByRole("button", { name: /โหลด|ดูตัวอย่าง|ถัดไป/ })
    .first()
    .click();
  await expect(dialog.getByText("Spotify รองรับเร็ว ๆ นี้ ตอนนี้ใช้ได้เฉพาะ Playlist ของ YouTube")).toBeVisible();
});

/** Every answer to a request for playlists waits a moment, as on a slow line. */
const slowPlaylists = (page: Page, ms: number, method: string) =>
  page.route("**/api/library/playlists**", async (route) => {
    if (route.request().method() === method) await new Promise((done) => setTimeout(done, ms));
    await route.continue();
  });

test("two quick edits of a playlist both hold, and after a refusal it shows what the server has (#210)", async ({
  page,
}) => {
  await setFakeDiscordUser(wen, [{ id: G_LIB, name: "Library Club", icon: null, owner: false }]);
  await signInThroughPopup(page, "Wen");
  await page.goto("/library");
  await page.getByRole("button", { name: "นำเข้า Playlist" }).click();
  const dialog = page.getByRole("dialog", { name: "นำเข้า Playlist" });
  await dialog.getByLabel("ลิงก์ Playlist ของ Spotify หรือ YouTube").fill(PLAYLIST_URL);
  await dialog.getByLabel("ลิงก์ Playlist ของ Spotify หรือ YouTube").press("Enter");
  const name = `Quick Edits ${Date.now()}`;
  await dialog.getByLabel("ชื่อ").fill(name);
  await dialog.getByRole("button", { name: "บันทึก" }).click();
  await page.getByRole("link", { name: new RegExp(name) }).click();
  const rows = page.getByTestId("library-track");
  await expect(rows).toHaveText([/Lemon/, /Idol/]);

  // Refused: the list shows what the server has.
  await page.route("**/api/library/playlists**", (route) =>
    route.request().method() === "PUT" ? route.fulfill({ status: 500 }) : route.continue(),
  );
  await page.getByRole("button", { name: "ลบ Idol ออกจาก Playlist" }).click();
  await expect(page.getByText("บันทึกไม่สำเร็จ ลองอีกครั้ง")).toBeVisible();
  await expect(rows).toHaveText([/Lemon/, /Idol/]);
  await page.unroute("**/api/library/playlists**");

  // The second song goes before the server has answered about the first.
  await slowPlaylists(page, 700, "PUT");
  let answered = 0;
  page.on("response", (res) => {
    if (res.request().method() === "PUT") answered++;
  });
  await page.getByRole("button", { name: "ลบ Lemon ออกจาก Playlist" }).click();
  await page.getByRole("button", { name: "ลบ Idol ออกจาก Playlist" }).click();
  expect(answered).toBe(0);
  await expect.poll(() => answered).toBe(2);
  await expect(rows).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
  await expect(rows).toHaveCount(0);
});

test("an import keeps the link that was previewed, and a second press while saving makes no second playlist (#210)", async ({
  page,
}) => {
  await setFakeDiscordUser(wen, [{ id: G_LIB, name: "Library Club", icon: null, owner: false }]);
  await signInThroughPopup(page, "Wen");
  await page.goto("/library");
  const made: Array<{ name: string; sourceUrl?: string }> = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/api/library/playlists")) made.push(r.postDataJSON());
  });
  await slowPlaylists(page, 700, "POST");
  await page.route("**/api/library/import", async (route) => {
    await new Promise((done) => setTimeout(done, 500));
    await route.continue();
  });

  await page.getByRole("button", { name: "นำเข้า Playlist" }).click();
  const dialog = page.getByRole("dialog", { name: "นำเข้า Playlist" });
  const link = dialog.getByLabel("ลิงก์ Playlist ของ Spotify หรือ YouTube");
  await link.fill(PLAYLIST_URL);
  await link.press("Enter");
  await link.fill("https://www.youtube.com/playlist?list=PLOTHER");
  await expect(dialog.getByText("E2E Mix")).toBeVisible();
  await dialog.getByLabel("ชื่อ").fill("Kept Link");
  await dialog.locator("button.ink").dblclick();
  await expect.soft(dialog.getByRole("button", { name: "กำลังบันทึก" })).toBeDisabled();
  await expect(dialog).toBeHidden();
  expect(made).toMatchObject([{ name: "Kept Link", sourceUrl: PLAYLIST_URL }]);
});

test("a second press while a new playlist is being made makes no second one (#210)", async ({ page }) => {
  await setFakeDiscordUser(wen, [{ id: G_LIB, name: "Library Club", icon: null, owner: false }]);
  await signInThroughPopup(page, "Wen");
  await page.goto("/library");
  await slowPlaylists(page, 700, "POST");
  await page.getByRole("button", { name: "สร้าง Playlist" }).click();
  const dialog = page.getByRole("dialog", { name: "สร้าง Playlist" });
  // The database keeps what earlier runs made.
  const name = `Only One ${Date.now()}`;
  await dialog.getByLabel("ชื่อ").fill(name);
  await dialog.locator("button.ink").dblclick();
  await expect.soft(dialog.getByRole("button", { name: "กำลังบันทึก" })).toBeDisabled();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("link", { name: new RegExp(name) })).toHaveCount(1);
});

test("what another tab changed before this one was connected still arrives (#218)", async ({ page, context }) => {
  await setFakeDiscordUser(wen, [{ id: G_LIB, name: "Library Club", icon: null, owner: false }]);
  await signInThroughPopup(page, "Wen");
  await page.goto("/library");
  await page.getByRole("button", { name: "นำเข้า Playlist" }).click();
  const dialog = page.getByRole("dialog", { name: "นำเข้า Playlist" });
  await dialog.getByLabel("ลิงก์ Playlist ของ Spotify หรือ YouTube").fill(PLAYLIST_URL);
  await dialog.getByLabel("ลิงก์ Playlist ของ Spotify หรือ YouTube").press("Enter");
  const name = `Before ${Date.now()}`;
  await dialog.getByLabel("ชื่อ").fill(name);
  await dialog.getByRole("button", { name: "บันทึก" }).click();
  await page.getByRole("link", { name: new RegExp(name) }).click();
  await expect(page.getByTestId("library-track")).toHaveText([/Lemon/, /Idol/]);

  // Two more tabs, which have loaded but whose connection is held back.
  let connect = () => {};
  const held = new Promise<void>((done) => {
    connect = done;
  });
  const [list, playlist] = [await context.newPage(), await context.newPage()];
  for (const tab of [list, playlist])
    await tab.routeWebSocket(/socket\.io/, async (ws) => {
      await held;
      ws.connectToServer();
    });
  await list.goto("/library");
  await playlist.goto(page.url());
  await expect(list.getByRole("link", { name: new RegExp(name) })).toBeVisible();
  await expect(list.getByRole("button", { name: "ถูกใจ Idol" })).toHaveCount(0);
  await expect(playlist.getByRole("heading", { name, level: 1 })).toBeVisible();

  const after = name.replace("Before", "After");
  await page.getByRole("button", { name: "เปลี่ยนชื่อ" }).click();
  await page.getByLabel("ชื่อ Playlist").fill(after);
  await page.getByRole("button", { name: "บันทึกชื่อ" }).click();
  await expect(page.getByText("เปลี่ยนชื่อแล้ว")).toBeVisible();
  const liked = page.waitForResponse((res) => res.request().method() !== "GET" && res.url().includes("/likes"));
  await page.getByRole("button", { name: "ถูกใจ Idol" }).click();
  expect((await liked).ok()).toBe(true);

  connect();
  await expect.soft(playlist.getByRole("heading", { name: after, level: 1 })).toBeVisible();
  await expect.soft(list.getByRole("link", { name: new RegExp(after) })).toBeVisible();
  await expect.soft(list.getByRole("button", { name: "ถูกใจ Idol" })).toBeVisible();

  const unliked = page.waitForResponse((res) => res.request().method() === "DELETE" && res.url().includes("/likes"));
  await page.getByRole("button", { name: "ถูกใจ Idol" }).click();
  expect((await unliked).ok()).toBe(true);
});
