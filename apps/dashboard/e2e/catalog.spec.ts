import { setFakeDiscordUser } from "@narze/fake-discord";
import {
  Channels,
  type CommandResult,
  DEFAULT_REDIS_URL,
  type GuildEvent,
  GuildEventTypes,
  PlayerCommandSchema,
  type PlayerState,
  RedisKeys,
} from "@narze/shared";
import { expect, type Locator, type Page, test } from "@playwright/test";
import Redis from "ioredis";
import { currentGuild, signInHere, signInThroughPopup, signOut } from "./support";

const G_PLAY = "936100000000000001";
const G_FAR = "936100000000000002";
const hana = { id: "460000000000000001", username: "hana", globalName: "Hana" };
const url = process.env.REDIS_URL ?? DEFAULT_REDIS_URL;
const redis = new Redis(url);
const bot = new Redis(url);
const received: unknown[] = [];
let answer: Omit<CommandResult, "id"> = { ok: true };
/** The Bot answers once this is done. */
let held: Promise<void> = Promise.resolve();
/** Keeps the Bot's answers back until the returned function is called. */
function hold(): () => void {
  let release: () => void = () => {};
  held = new Promise<void>((resolve) => {
    release = resolve;
  });
  return release;
}

test.beforeAll(async () => {
  await redis.sadd(RedisKeys.botGuilds, G_PLAY, G_FAR);
  await redis.del(RedisKeys.playerSummary(G_PLAY), RedisKeys.playerSummary(G_FAR));
  // Hana is in a voice channel of Play Club only; Far Club has no Player and she is not in voice.
  await redis.hset(RedisKeys.voiceStates(G_PLAY), hana.id, "93");
  await bot.subscribe(Channels.botCommands);
  bot.on("message", async (_channel, raw) => {
    const command = PlayerCommandSchema.parse(JSON.parse(raw));
    // bot:commands is shared by every spec's pages: count only this spec's servers.
    if (command.guildId !== G_PLAY && command.guildId !== G_FAR) return;
    received.push(command);
    await held;
    void redis.publish(Channels.botCommandResults, JSON.stringify({ id: command.id, ...answer }));
  });
});

test.beforeEach(() => {
  answer = { ok: true };
  held = Promise.resolve();
});

test.afterAll(async () => {
  await redis.srem(RedisKeys.botGuilds, G_PLAY, G_FAR);
  await redis.del(RedisKeys.voiceStates(G_PLAY), RedisKeys.playerState(G_PLAY), RedisKeys.playerSummary(G_PLAY));
  await bot.quit();
  await redis.quit();
});

test("search, open an artist, and play a track; the server is asked for once, then remembered (#105, #186)", async ({
  page,
}) => {
  await setFakeDiscordUser(hana, [
    { id: G_PLAY, name: "Play Club", icon: null, owner: false },
    { id: G_FAR, name: "Far Club", icon: null, owner: false },
  ]);
  await signInThroughPopup(page, "Hana");
  await page.goto("/search");

  await page.getByRole("searchbox", { name: "ค้นหาเพลง ศิลปิน หรืออัลบั้ม" }).fill("yoasobi");
  const top = page.getByTestId("top-result");
  await expect(top).toContainText("YOASOBI");
  await expect(top.getByRole("link", { name: "YOASOBI" })).toBeVisible();
  // The whole card opens the page, not only the one line of its name, once that name has faded in.
  await expect(async () => {
    await top.click({ position: { x: 40, y: 40 }, timeout: 1000 });
    await expect(page).toHaveURL("/artist/a1", { timeout: 2000 });
  }).toPass({ timeout: 15_000 });

  await expect(page.getByRole("heading", { name: "YOASOBI", level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: "THE BOOK" })).toBeVisible();
  await page.getByRole("button", { name: "เพิ่ม Idol ต่อคิว" }).click();

  const dialog = page.getByRole("dialog", { name: "เลือกเซิร์ฟเวอร์" });
  await expect(dialog.getByRole("button", { name: /Far Club/ })).toBeDisabled();
  await expect(dialog.getByText("เข้าห้องเสียงก่อนถึงจะเริ่มเล่นได้")).toBeVisible();
  await dialog.getByRole("button", { name: /Play Club/ }).click();
  await expect(page.getByText("กำลังเล่น Idol")).toBeVisible();
  await expect(dialog).toBeHidden();
  // The way to where it played.
  await page.getByRole("navigation", { name: "เมนูหลัก" }).getByRole("link", { name: "เพลง" }).click();
  await expect(page).toHaveURL(`/guilds/${G_PLAY}`);
  expect(received).toContainEqual(
    expect.objectContaining({
      guildId: G_PLAY,
      command: expect.objectContaining({ action: "play", query: "https://open.spotify.com/track/t1" }),
    }),
  );
});

test("YouTube Music mode searches through Lavalink (#105, spec #57)", async ({ page }) => {
  await setFakeDiscordUser(hana, [{ id: G_PLAY, name: "Play Club", icon: null, owner: false }]);
  await signInThroughPopup(page, "Hana");
  await page.goto("/search");
  await page.getByRole("searchbox", { name: "ค้นหาเพลง ศิลปิน หรืออัลบั้ม" }).fill("lemon");
  await page.getByRole("tab", { name: "YouTube Music" }).click();
  const best = page.getByTestId("top-result");
  // In the catalog of the fake Lavalink only.
  await expect(best).toContainText("Lemon");
  // The rest follow as rows, without the best match a second time (#190).
  await expect(page.getByTestId("song-row")).toHaveText([/Flower.*Lemon Soda/]);
});

test("the field over the Queue adds straight into that server, no server picker (#105, spec #85)", async ({ page }) => {
  received.length = 0;
  await setFakeDiscordUser(hana, [{ id: G_PLAY, name: "Play Club", icon: null, owner: false }]);
  await signInThroughPopup(page, "Hana");
  await page.goto(`/guilds/${G_PLAY}`);
  const column = page.getByTestId("queue-column");
  await column.getByRole("searchbox").fill("idol");
  await column.getByRole("button", { name: "เล่น Idol", exact: true }).click();
  await expect(page.getByText("กำลังเล่น Idol")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(received).toContainEqual(
    expect.objectContaining({
      guildId: G_PLAY,
      command: expect.objectContaining({ query: "https://open.spotify.com/track/t1" }),
    }),
  );
});

test("without Spotify its sources are left out and search opens on YouTube Music; a SoundCloud link says it is coming (#157, #207)", async ({
  page,
}) => {
  // What the Backend answers with no Spotify credentials (its own test covers how it decides).
  await page.route("**/api/sources", (route) => route.fulfill({ json: { spotify: false, soundcloud: false } }));
  await setFakeDiscordUser(hana, [{ id: G_PLAY, name: "Play Club", icon: null, owner: false }]);
  await signInThroughPopup(page, "Hana");
  await page.goto("/search");
  await page.getByRole("searchbox", { name: "ค้นหาเพลง ศิลปิน หรืออัลบั้ม" }).fill("lemon");
  await expect(page.getByRole("tablist", { name: "แหล่งเพลง" }).getByRole("tab")).toHaveText([
    "YouTube",
    "YouTube Music",
  ]);
  await expect(page.getByRole("tab", { name: "YouTube Music" })).toHaveAttribute("aria-selected", "true");
  // The search went to YouTube Music, and found something.
  await expect(page.getByTestId("top-result")).toContainText("Lemon");
  // A SoundCloud link is not offered as playable.
  await page.getByRole("searchbox", { name: "ค้นหาเพลง ศิลปิน หรืออัลบั้ม" }).fill("https://soundcloud.com/yoasobi/idol");
  await expect(page.getByText("SoundCloud รองรับเร็ว ๆ นี้")).toBeVisible();
  await expect(page.getByRole("button", { name: "เล่นลิงก์นี้" })).toHaveCount(0);
  // A Spotify playlist link says the same; a track link still plays (by its title, spec #70).
  const box = page.getByRole("searchbox", { name: "ค้นหาเพลง ศิลปิน หรืออัลบั้ม" });
  await box.fill("https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M");
  await expect(page.getByText("Spotify รองรับเร็ว ๆ นี้")).toBeVisible();
  await expect(page.getByRole("button", { name: "เล่น Playlist นี้" })).toHaveCount(0);
  await box.fill("https://open.spotify.com/track/abc");
  await expect(page.getByRole("button", { name: "เล่นลิงก์นี้" })).toBeVisible();
});

const BOX = { name: "ค้นหาเพลง ศิลปิน หรืออัลบั้ม" } as const;

/** Signed in, on Search, in Play Club, with YouTube Music picked and nothing typed. */
async function onSearch(page: Page): Promise<void> {
  await setFakeDiscordUser(hana, [{ id: G_PLAY, name: "Play Club", icon: null, owner: false }]);
  await signInThroughPopup(page, "Hana");
  await page.goto(`/guilds/${G_PLAY}`);
  await expect(currentGuild(page)).toContainText("Play Club");
  await page.goto("/search");
  const box = page.getByRole("searchbox", BOX);
  await box.fill("lemon");
  await page.getByRole("tab", { name: "YouTube Music" }).click();
  await box.fill("");
}

test("the best match is a larger card on every screen, and it and each row can be added or played next (#190)", async ({
  page,
}) => {
  const stop = await playIdol();
  await onSearch(page);
  await page.getByRole("searchbox", BOX).fill("lemon");
  const card = page.getByTestId("top-result");
  const row = page.getByTestId("song-row");
  for (const width of [320, 390, 1024, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(card).toContainText("Lemon");
    const [large, small] = [await card.boundingBox(), await row.boundingBox()];
    expect(large?.height ?? 0, `${width}`).toBeGreaterThan((small?.height ?? 0) * 1.5);
    for (const button of [...(await card.getByRole("button").all()), ...(await row.getByRole("button").all())]) {
      const box = await button.boundingBox();
      const what = `${await button.getAttribute("aria-label")} at ${width}`;
      expect(box?.height, what).toBeGreaterThanOrEqual(44);
      expect(box?.width, what).toBeGreaterThanOrEqual(44);
    }
    const spill = () =>
      page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(await spill(), `sideways scroll at ${width}`).toBeLessThanOrEqual(0);
  }

  for (const [press, next, query, said] of [
    [card.getByRole("button", { name: "เพิ่มต่อคิว" }), false, "lemon", "เพิ่มแล้ว อยู่ลำดับที่ 3"],
    [card.getByRole("button", { name: "เล่นถัดไป" }), true, "lemon", "จะเล่นเป็นเพลงถัดไป"],
    [row.getByRole("button", { name: "เพิ่ม Flower ต่อคิว" }), false, "flower", "เพิ่มแล้ว อยู่ลำดับที่ 3"],
    [row.getByRole("button", { name: "เล่นถัดไป: Flower" }), true, "flower", "จะเล่นเป็นเพลงถัดไป"],
  ] as const) {
    received.length = 0;
    answer = { ok: true, undo: "u1", place: next ? 1 : 3 };
    await press.click();
    await expect
      .poll(() => received)
      .toContainEqual(
        expect.objectContaining({
          guildId: G_PLAY,
          command: expect.objectContaining({
            action: "play",
            query: `https://music.youtube.com/watch?v=${query}`,
            next,
          }),
        }),
      );
    // The one before is still leaving while this one comes, and may say the same.
    await expect(page.getByText(said)).toHaveCount(1);
    await expect(page.getByText(said)).toBeVisible();
  }

  answer = { ok: false, error: "not-found" };
  await card.getByRole("button", { name: "เล่นถัดไป" }).click();
  await expect(page.getByText("เพิ่มไม่ได้: ไม่พบเพลงที่ค้นหา")).toBeVisible();

  // With nothing playing there is no Queue to go to: the song just plays.
  await stop();
  await expect(card.getByRole("button")).toHaveText(["เล่นเลย"]);
  await expect(row.getByRole("button")).toHaveAccessibleName("เล่น Flower");
});

test("before typing there are artists to try, while typing the sources, which move nothing (#207)", async ({
  page,
}) => {
  const stop = await playIdol();
  await page.route("**/api/history/top?guildId=**", (route) =>
    route.fulfill({
      json: ["YOASOBI", "Kenshi Yonezu", "YOASOBI", "Aimer", "Ado", "LiSA"].map((artist, i) => ({
        title: `Song ${i}`,
        artist,
        uri: `https://music.youtube.com/watch?v=often-${i}`,
        thumbnail: null,
        durationMs: 200_000,
        playCount: 9 - i,
      })),
    }),
  );
  await onSearch(page);
  const box = page.getByRole("searchbox", BOX);
  const words = page.getByRole("group", { name: "ลองค้น" });
  const sources = page.getByRole("tablist", { name: "แหล่งเพลง" });
  await expect(words.getByRole("button")).toHaveText(["YOASOBI", "Kenshi Yonezu", "Aimer", "Ado"]);
  await expect(sources).toHaveCount(0);
  await words.getByRole("button", { name: "Kenshi Yonezu" }).click();
  await expect(box).toHaveValue("Kenshi Yonezu");
  // The button is gone with its row; what is typed next goes in the field.
  await expect(box).toBeFocused();
  await expect(words).toHaveCount(0);

  await box.fill("lemon");
  const card = page.getByTestId("top-result");
  const heading = page.getByRole("heading", { name: "เพลงอื่นที่เจอ" });
  await expect(card).toContainText("Lemon");
  for (const width of [320, 390, 1024, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    // Straight under the field, and the pills in the line of the heading: no taller than its words.
    const y = async (what: Locator) => {
      const found = await what.boundingBox();
      if (!found) throw new Error("not on screen");
      return { top: found.y, middle: found.y + found.height / 2, bottom: found.y + found.height };
    };
    const field = await y(page.locator(".field", { has: box }));
    const best = await y(card);
    const title = await y(heading);
    const tabs = await y(sources);
    const row = await y(page.getByTestId("song-row").first());
    expect(best.top - field.bottom, `${width}`).toBeLessThanOrEqual(20);
    expect(Math.abs(tabs.middle - title.middle), `${width}`).toBeLessThan(1);
    expect(row.top - title.bottom, `${width}`).toBeLessThanOrEqual(16);
    // Each one takes a press 21px from its middle, also where the line has to scroll to it.
    for (const tab of await sources.getByRole("tab").all()) {
      await tab.evaluate((el) => el.scrollIntoView({ block: "center", inline: "center" }));
      const reach = await tab.evaluate((el) => {
        const { left, top, width: w, height } = el.getBoundingClientRect();
        const at = (dy: number) => el.contains(document.elementFromPoint(left + w / 2, top + height / 2 + dy));
        return at(-21) && at(21);
      });
      expect(reach, `${await tab.textContent()} at ${width}`).toBe(true);
    }
  }
  // Another source, while it is asked and once it has answered: nothing is anywhere else, also not the pill pressed.
  for (const [width, name] of [
    [1440, "YouTube"],
    [390, "YouTube Music"],
  ] as const) {
    await page.setViewportSize({ width, height: 844 });
    const tab = sources.getByRole("tab", { name, exact: true });
    await tab.evaluate((el) => el.scrollIntoView({ block: "nearest", inline: "nearest" }));
    const places = () =>
      Promise.all([card, heading, page.getByTestId("song-row").first(), tab].map((what) => what.boundingBox()));
    const before = await places();
    let answer = () => {};
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    await page.route("**/api/search?**", async (route) => {
      await held;
      await route.continue();
    });
    const asked = page.waitForRequest(/\/api\/search\?/);
    const answered = page.waitForResponse(/\/api\/search\?/);
    await tab.click();
    await asked;
    await expect(tab).toHaveAttribute("aria-selected", "true");
    expect(await places(), `asked at ${width}`).toEqual(before);
    answer();
    await answered;
    await expect(page.getByLabel("กำลังค้นหา")).toHaveCount(0);
    expect(await places(), `answered at ${width}`).toEqual(before);
    await page.unroute("**/api/search?**");
  }
  // The microphone is drawn 37px wide and takes a press in 44 (#207).
  const mic = page.getByRole("main").getByRole("button", { name: "สั่งด้วยเสียง" });
  expect(
    await mic.evaluate((el) => {
      const { left, top, width, height } = el.getBoundingClientRect();
      const [x, y] = [left + width / 2, top + height / 2];
      return [
        [-21, 0],
        [21, 0],
        [0, -21],
        [0, 21],
      ].map(([dx = 0, dy = 0]) => el.contains(document.elementFromPoint(x + dx, y + dy)));
    }),
  ).toEqual([true, true, true, true]);
  // A phone has no room to spare for words to try.
  await page.setViewportSize({ width: 390, height: 844 });
  await box.fill("");
  await expect(page.getByTestId("top-played").first()).toBeVisible();
  await expect(words).toHaveCount(0);
  await stop();
});

test("searching, finding nothing and failing each say so; a retry searches again (#190)", async ({ page }) => {
  await onSearch(page);
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let failing = false;
  await page.route("**/api/search?**", async (route) => {
    if (failing) return route.fulfill({ status: 503 });
    await held;
    await route.continue();
  });
  const box = page.getByRole("searchbox", BOX);
  const main = page.getByRole("main");
  await box.fill("lemon");
  await expect(main.getByRole("status", { name: "กำลังค้นหา" })).toBeVisible();
  release();
  await expect(page.getByTestId("top-result")).toContainText("Lemon");
  await expect(main.getByRole("status", { name: "กำลังค้นหา" })).toHaveCount(0);

  await box.fill("no such song");
  await expect(main.getByText("ไม่พบ “no such song”")).toBeVisible();
  await expect(page.getByTestId("top-result")).toHaveCount(0);

  failing = true;
  await box.fill("lemon again");
  await expect(main.getByText("ค้นหาไม่สำเร็จ")).toBeVisible();
  await expect(main.getByText(/^ไม่พบ/)).toHaveCount(0);
  failing = false;
  await box.fill("lemon ag");
  await expect(main.getByText("ไม่พบ “lemon ag”")).toBeVisible();
  failing = true;
  await box.fill("flower");
  await expect(main.getByText("ค้นหาไม่สำเร็จ")).toBeVisible();
  failing = false;
  await main.getByRole("button", { name: "ลองอีกครั้ง" }).click();
  await expect(page.getByTestId("top-result")).toContainText("Flower");
});

test("a late answer to an older search never replaces a newer one (#190)", async ({ page }) => {
  await onSearch(page);
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let asked = false;
  await page.route("**/api/search?q=flower&**", async (route) => {
    asked = true;
    await held;
    // The page may have given the request up; its answer then has nowhere to go.
    await route.continue().catch(() => {});
  });
  const box = page.getByRole("searchbox", BOX);
  await box.fill("flower");
  await expect.poll(() => asked).toBe(true);
  await box.fill("lemon");
  const card = page.getByTestId("top-result");
  await expect(card).toContainText("Lemon");
  release();
  await page.waitForTimeout(500);
  await expect(card.getByRole("heading")).toHaveText("Lemon");
});

/** Play Club has a song, Idol, until the returned function is called. Paused: it still counts as the current one. */
async function playIdol(): Promise<() => Promise<void>> {
  const state: PlayerState = {
    guildId: G_PLAY,
    current: {
      uri: "https://music.youtube.com/watch?v=idol",
      source: "youtubemusic",
      title: "Idol",
      author: "YOASOBI",
      durationMs: 213_000,
      artworkUrl: null,
      requester: { id: hana.id, name: "Hana", avatarUrl: null },
    },
    positionMs: 10_000,
    syncedAt: Date.now(),
    paused: true,
    volume: 15,
    loop: "off",
    twentyFourSeven: false,
    queue: [],
    revision: 1,
    epoch: "catalog-e2e",
    lastSeekAt: null,
    voiceChannelId: "93",
  };
  // The event too: the Backend may already remember this server as having no Player (ADR-0006).
  const tell = (type: string, data: unknown) => {
    const event: GuildEvent = { type, guildId: G_PLAY, revision: 1, sequence: 1, ts: Date.now(), data };
    return redis.publish(Channels.guildEvents, JSON.stringify(event));
  };
  await redis.set(RedisKeys.playerState(G_PLAY), JSON.stringify(state));
  await redis.set(
    RedisKeys.playerSummary(G_PLAY),
    JSON.stringify({ playing: false, queueLength: 0, voiceChannelId: "93" }),
  );
  await tell(GuildEventTypes.playerState, state);
  return async () => {
    await redis.del(RedisKeys.playerState(G_PLAY), RedisKeys.playerSummary(G_PLAY));
    await tell(GuildEventTypes.playerGone, null);
  };
}

test("play now says what it cuts before the press, and can be undone after it (#191)", async ({ page }) => {
  const stop = await playIdol();
  try {
    await onSearch(page);
    await page.getByRole("searchbox", BOX).fill("lemon");
    const card = page.getByTestId("top-result");
    await expect(card).toContainText("เล่นเลย จะตัดเพลง “Idol” ที่เล่นอยู่");
    const playNow = card.getByRole("button", { name: "เล่นเลย" });
    await expect(playNow).toHaveAccessibleDescription(/Idol/);

    received.length = 0;
    answer = { ok: true, undo: "u1" };
    await playNow.click();
    await expect(page.getByText("กำลังเล่น Lemon")).toBeVisible();
    expect(received).toContainEqual(
      expect.objectContaining({
        guildId: G_PLAY,
        command: expect.objectContaining({ action: "play", now: true, next: false }),
      }),
    );
    const undo = page.getByRole("button", { name: "เลิกทำ" });
    // Polled: the toast is a little smaller until it has come in.
    await expect
      .poll(async () => {
        const box = await undo.boundingBox();
        return Math.min(box?.height ?? 0, box?.width ?? 0);
      })
      .toBeGreaterThanOrEqual(44);
    answer = { ok: true };
    await undo.click();
    await expect(page.getByText("กลับไปเล่นเพลงเดิมต่อแล้ว")).toBeVisible();
    await expect(undo).toHaveCount(0);
    expect(received.at(-1)).toMatchObject({ guildId: G_PLAY, command: { action: "undo", id: "u1" } });

    // Someone changed the Queue in between.
    answer = { ok: true, undo: "u2" };
    await playNow.click();
    await expect(undo).toBeVisible();
    answer = { ok: false, error: "undo-changed" };
    await undo.click();
    await expect(page.getByText("เลิกทำไม่ได้: คิวเปลี่ยนไปแล้ว")).toBeVisible();

    // Nothing was cut: nothing to undo.
    answer = { ok: true };
    await playNow.click();
    await expect(page.getByText("กำลังเล่น Lemon")).toBeVisible();
    await expect(undo).toHaveCount(0);

    // A song that went into the Queue comes out again (#207).
    answer = { ok: true, undo: "u3", place: 1 };
    await card.getByRole("button", { name: "เพิ่มต่อคิว" }).click();
    await expect(page.getByText("เพิ่มแล้ว อยู่ลำดับที่ 1")).toBeVisible();
    answer = { ok: true };
    await undo.click();
    await expect(page.getByText("เอา Lemon ออกแล้ว")).toBeVisible();
    expect(received.at(-1)).toMatchObject({ guildId: G_PLAY, command: { action: "undo", id: "u3" } });
  } finally {
    await stop();
  }
});

const menu = (page: Page) => page.getByRole("navigation", { name: "เมนูหลัก" });

test("over the Queue, a second press while the first is on its way is not a second song (#191)", async ({ page }) => {
  await setFakeDiscordUser(hana, [{ id: G_PLAY, name: "Play Club", icon: null, owner: false }]);
  await signInThroughPopup(page, "Hana");
  await page.goto(`/guilds/${G_PLAY}`);
  const column = page.getByTestId("queue-column");
  await column.getByRole("searchbox").fill("idol");
  const play = column.getByRole("button", { name: "เล่น Idol", exact: true });
  received.length = 0;
  answer = { ok: true };
  const release = hold();
  await play.click();
  await expect(column.getByTestId("song-row")).toContainText("กำลังเพิ่ม");
  // Forced: the button says it is not to be pressed now.
  await play.click({ force: true });
  await page.waitForTimeout(500);
  expect(received).toHaveLength(1);
  release();
  await expect(page.getByText("กำลังเล่น Idol")).toBeVisible();
});

test("what became of a song, and its undo, follow the user to the next page (#190, #191)", async ({ page }) => {
  const stop = await playIdol();
  await onSearch(page);
  await page.getByRole("searchbox", BOX).fill("lemon");
  const playNow = page.getByTestId("top-result").getByRole("button", { name: "เล่นเลย" });
  const undo = page.getByRole("button", { name: "เลิกทำ" });
  answer = { ok: true, undo: "u1" };
  await playNow.click();
  await expect(undo).toBeVisible();
  await menu(page).getByRole("link", { name: "เพลง" }).click();
  await expect(page).toHaveURL(`/guilds/${G_PLAY}`);
  answer = { ok: true };
  await undo.click();
  await expect(page.getByText("กลับไปเล่นเพลงเดิมต่อแล้ว")).toBeVisible();
  await stop();
  expect(received.at(-1)).toMatchObject({ guildId: G_PLAY, command: { action: "undo", id: "u1" } });

  // Refused after the page was left.
  await menu(page).getByRole("link", { name: "ค้นหา" }).click();
  await page.getByRole("searchbox", BOX).fill("lemon");
  await page.getByRole("tab", { name: "YouTube Music" }).click();
  await expect(page.getByTestId("top-result")).toContainText("Lemon");
  received.length = 0;
  answer = { ok: false, error: "not-found" };
  const release = hold();
  await playNow.click();
  await expect.poll(() => received.length).toBe(1);
  await menu(page).getByRole("link", { name: "ที่ถูกใจ" }).click();
  await expect(page).toHaveURL("/library");
  release();
  await expect(page.getByText("เล่นไม่ได้: ไม่พบเพลงที่ค้นหา")).toBeVisible();
});

test("an undo offered in the phone's add sheet is still there after closing it (#191, #207)", async ({ page }) => {
  await setFakeDiscordUser(hana, [{ id: G_PLAY, name: "Play Club", icon: null, owner: false }]);
  await signInThroughPopup(page, "Hana");
  await page.setViewportSize({ width: 390, height: 844 });
  const stop = await playIdol();
  try {
    await page.goto(`/guilds/${G_PLAY}`);
    await page.getByTestId("phone-player").getByRole("button", { name: "เพิ่มเพลง" }).click();
    const add = page.getByRole("dialog", { name: "เพิ่มเพลง" });
    await add.getByRole("searchbox", BOX).fill("lemon");
    await add.getByRole("tab", { name: "YouTube Music" }).click();
    await expect(add.getByTestId("top-result")).toContainText("Lemon");
    answer = { ok: true, undo: "u1" };
    await add.getByRole("button", { name: "เล่นเลย" }).click();
    const undo = page.getByRole("button", { name: "เลิกทำ" });
    // Said once, over the search.
    await expect(add.getByRole("button", { name: "เลิกทำ" })).toBeVisible();
    await expect(undo).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(add).toBeHidden();
    await expect(undo).toBeVisible();
  } finally {
    await stop();
  }
});

test("signing out takes the undo with it: the next user is not offered it (#191)", async ({ page }) => {
  await onSearch(page);
  await page.getByRole("searchbox", BOX).fill("lemon");
  answer = { ok: true, undo: "u1" };
  await page.getByTestId("top-result").getByRole("button", { name: "เล่นเลย" }).click();
  const undo = page.getByRole("button", { name: "เลิกทำ" });
  await expect(undo).toBeVisible();
  await signOut(page);
  await signInHere(page, "Hana");
  await expect(page.getByRole("heading", { name: "ตั้งค่า", level: 1 })).toBeVisible();
  await expect(undo).toHaveCount(0);
});
