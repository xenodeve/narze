import { setFakeDiscordUser } from "@narze/fake-discord";
import { Channels, DEFAULT_REDIS_URL, GuildEventTypes, type PlayerState, RedisKeys, type Track } from "@narze/shared";
import { expect, type Page, test } from "@playwright/test";
import Redis from "ioredis";
import { setArt, signInThroughPopup } from "./support";

const G = "952100000000000001";
const ivy = { id: "482000000000000001", username: "ivy", globalName: "Ivy" };
const redis = new Redis(process.env.REDIS_URL ?? DEFAULT_REDIS_URL);
const RUN = Date.now();
let revision = 0;
// The pictures these two songs get (packages/shared/test/stand-in.test.ts).
const LEMON = "/art/art-12.jpg";
const IDOL = "/art/art-01.jpg";

const track = (title: string, artworkUrl: string | null = null): Track => ({
  uri: `https://music.youtube.com/watch?v=${title.toLowerCase()}`,
  source: "youtubemusic",
  title,
  author: `${title} Artist`,
  durationMs: 180_000,
  artworkUrl,
  requester: { id: ivy.id, name: "Ivy", avatarUrl: null },
});

/** What the Bot last said about the Player; each test loads the page after it. */
async function playing(current: Track, queue: Track[]): Promise<void> {
  const state: PlayerState = {
    guildId: G,
    current,
    positionMs: 0,
    syncedAt: Date.now(),
    paused: true,
    volume: 15,
    loop: "off",
    twentyFourSeven: false,
    queue,
    revision: ++revision,
    epoch: `stand-in-e2e-${RUN}`,
    lastSeekAt: null,
    voiceChannelId: "93",
  };
  await redis.set(RedisKeys.playerState(G), JSON.stringify(state));
  // The Backend keeps the state it has read; only an event replaces it.
  await redis.publish(
    Channels.guildEvents,
    JSON.stringify({
      type: GuildEventTypes.playerState,
      guildId: G,
      revision,
      sequence: revision,
      ts: Date.now(),
      data: state,
    }),
  );
}

const stage = (page: Page) => page.getByTestId("now-artwork");
const rows = (page: Page) => page.getByTestId("queue-row");

test.beforeAll(async () => {
  await redis.sadd(RedisKeys.botGuilds, G);
  await setFakeDiscordUser(ivy, [{ id: G, name: "No Cover Club", icon: null, owner: true }]);
});

test.afterAll(async () => {
  await redis.srem(RedisKeys.botGuilds, G);
  await redis.del(RedisKeys.playerState(G));
  await redis.quit();
});

test("a song without artwork shows the same picture on the stage, in the queue and after a reload (#192)", async ({
  page,
}) => {
  await playing(track("Lemon"), [track("Lemon"), track("Idol")]);
  await setArt(page, true);
  await signInThroughPopup(page, "Ivy");
  await page.goto(`/guilds/${G}`);
  for (let visit = 0; visit < 2; visit++) {
    await expect(stage(page)).toHaveAttribute("src", LEMON);
    await expect(stage(page)).toHaveCSS("object-position", "50% 40%");
    await expect(stage(page)).toHaveCSS("opacity", "1");
    await expect(rows(page).nth(0).getByTestId("cover")).toHaveAttribute("src", LEMON);
    await expect(rows(page).nth(1).getByTestId("cover")).toHaveAttribute("src", IDOL);
    await page.reload();
  }
});

test("the picture is only drawn: liking the song saves no artwork for it (#192)", async ({ page }) => {
  await playing(track("Lemon"), []);
  await setArt(page, true);
  await signInThroughPopup(page, "Ivy");
  // Answered here, so no like is left in the database.
  await page.route("**/api/library/likes", (route) =>
    route.request().method() === "GET" ? route.fulfill({ json: [] }) : route.fulfill({ status: 500 }),
  );
  await page.goto(`/guilds/${G}`);
  await expect(stage(page)).toHaveAttribute("src", LEMON);
  const saved = page.waitForRequest(
    (r) => r.url().includes("/api/library/likes") && !["GET", "OPTIONS"].includes(r.method()),
  );
  await page.getByRole("button", { name: "ถูกใจ Lemon" }).click();
  expect((await saved).postData() ?? "").not.toContain("/art/");
});

test("artwork that does not load gives way to the song's picture (#192)", async ({ page }) => {
  const gone = "https://img.example/gone.jpg";
  await page.route(gone, (route) => route.fulfill({ status: 404 }));
  await playing(track("Lemon", gone), [track("Idol", gone)]);
  await setArt(page, true);
  await signInThroughPopup(page, "Ivy");
  await page.goto(`/guilds/${G}`);
  await expect(stage(page)).toHaveCount(1);
  await expect(stage(page)).toHaveAttribute("src", LEMON);
  await expect(rows(page).getByTestId("cover")).toHaveAttribute("src", IDOL);
});

test("without the pictures a song without artwork shows the plain pattern, and none is asked for (#192)", async ({
  page,
}) => {
  const asked: string[] = [];
  page.on("request", (r) => r.url().includes("/art/") && asked.push(r.url()));
  await playing(track("Lemon"), [track("Idol")]);
  await setArt(page, false);
  await signInThroughPopup(page, "Ivy");
  await page.goto(`/guilds/${G}`);
  await expect(rows(page).getByTestId("cover-plain")).toBeVisible();
  // The stage and the one queue row.
  await expect(page.getByTestId("cover-plain")).toHaveCount(2);
  await expect(stage(page)).toHaveCount(0);
  const box = await page.getByTestId("cover-plain").first().boundingBox();
  expect(box?.width).toBeGreaterThanOrEqual(160);
  expect(asked).toEqual([]);
});
