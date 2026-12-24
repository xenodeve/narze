import { setFakeDiscordUser } from "@narze/fake-discord";
import {
  Channels,
  DEFAULT_REDIS_URL,
  type GuildEvent,
  GuildEventTypes,
  PlayerCommandSchema,
  type PlayerState,
  type PlayerSummary,
  RedisKeys,
  type Track,
  type VoiceChannelList,
} from "@narze/shared";
import { expect, type Page, test } from "@playwright/test";
import Redis from "ioredis";
import { signInThroughPopup } from "./support";

const GUILD = "944000000000000001";
const VOICE = "94";
/** Not the owner: who may control follows the voice channel. */
const member = { id: "499400000000000001", username: "rewa", globalName: "Rewa" };
const url = process.env.REDIS_URL ?? DEFAULT_REDIS_URL;
const RUN = Date.now();
const redis = new Redis(url);
const bot = new Redis(url);
const heard: string[] = [];
let revision = 100;

const track = (title: string): Track => ({
  uri: `https://music.youtube.com/watch?v=${title.toLowerCase()}`,
  source: "youtubemusic",
  title,
  author: `${title} Artist`,
  durationMs: 180_000,
  artworkUrl: null,
  requester: { id: member.id, name: "Rewa", avatarUrl: null },
});

const send = (type: string, data: unknown, at = 0) => {
  const event: GuildEvent = { type, guildId: GUILD, revision: at, sequence: at, ts: Date.now(), data };
  return redis.publish(Channels.guildEvents, JSON.stringify(event));
};

/** The test plays the Bot. `step`: how far the Queue Revision moves; more than one is a lost event. */
async function publish(current: string, queue: string[], step = 1): Promise<void> {
  revision += step;
  const state: PlayerState = {
    guildId: GUILD,
    current: track(current),
    positionMs: 0,
    syncedAt: Date.now(),
    paused: false,
    volume: 15,
    loop: "off",
    twentyFourSeven: false,
    queue: queue.map(track),
    revision,
    epoch: `reconnect-e2e-${RUN}`,
    lastSeekAt: null,
    voiceChannelId: VOICE,
  };
  const summary: PlayerSummary = { playing: true, queueLength: queue.length, voiceChannelId: VOICE };
  await redis.set(RedisKeys.playerState(GUILD), JSON.stringify(state));
  await redis.set(RedisKeys.playerSummary(GUILD), JSON.stringify(summary));
  await send(GuildEventTypes.playerState, state, revision);
}

/** Rewa joins the Bot's voice channel, or leaves it. */
async function inVoice(joined: boolean): Promise<void> {
  if (joined) await redis.hset(RedisKeys.voiceStates(GUILD), member.id, VOICE);
  else await redis.hdel(RedisKeys.voiceStates(GUILD), member.id);
  const members = joined ? [{ id: member.id, name: "Rewa", avatarUrl: null }] : [];
  const list: VoiceChannelList = [{ id: VOICE, name: "Lounge", members }];
  await redis.set(RedisKeys.voiceChannels(GUILD), JSON.stringify(list));
  await send(GuildEventTypes.voiceUpdate, list);
}

const rows = (page: Page) => page.getByTestId("queue-row");
const pause = (page: Page) => page.getByRole("button", { name: "พัก", exact: true });
/** Open tabs as the Backend counts them. */
const tabs = () => redis.hget(RedisKeys.presence, member.id);

test.beforeAll(async () => {
  await redis.sadd(RedisKeys.botGuilds, GUILD);
  await bot.subscribe(Channels.botCommands);
  bot.on("message", (_channel, raw) => {
    const cmd = PlayerCommandSchema.parse(JSON.parse(raw));
    if (cmd.guildId !== GUILD) return;
    heard.push(cmd.command.action);
    void redis.publish(Channels.botCommandResults, JSON.stringify({ id: cmd.id, ok: true }));
  });
});

test.beforeEach(async ({ page }) => {
  await inVoice(true);
  await publish("Lemon", ["Gurenge"]);
  await setFakeDiscordUser(member, [{ id: GUILD, name: "Reconnect Club", icon: null, owner: false }]);
  await signInThroughPopup(page, "Rewa");
});

test.afterAll(async () => {
  await redis.srem(RedisKeys.botGuilds, GUILD);
  await redis.del(
    RedisKeys.playerState(GUILD),
    RedisKeys.playerSummary(GUILD),
    RedisKeys.voiceStates(GUILD),
    RedisKeys.voiceChannels(GUILD),
  );
  await bot.quit();
  await redis.quit();
});

test("a tab that lost its connection shows the right song, Queue and controls again, without a reload (#209)", async ({
  page,
}) => {
  let network = Promise.resolve();
  let cut: () => Promise<void> = async () => {};
  await page.routeWebSocket(/socket\.io/, async (ws) => {
    // While the network is away a new try waits, as lost packets do. Not ws.close(): a socket closed before it
    // opened, without the error a browser gives, leaves socket.io waiting for its 20 s timeout.
    await network;
    ws.connectToServer();
    cut = () => ws.close();
  });
  await page.goto(`/guilds/${GUILD}`);
  await expect(page.getByRole("heading", { name: "Lemon" })).toBeVisible();
  await expect(rows(page)).toContainText(["Gurenge"]);
  await expect(pause(page)).toBeVisible();
  await expect.poll(tabs).toBe("1");
  await page.evaluate(() => Object.assign(window, { sameDocument: true }));

  let restore = () => {};
  network = new Promise((resolve) => {
    restore = resolve;
  });
  await cut();
  // Only once the Backend has let go of the tab is an event really missed.
  await expect.poll(tabs).toBeNull();
  await publish("Idol", ["Pretender", "Kaikai"]);
  await inVoice(false);
  // The missed events are not here by another way.
  await page.waitForTimeout(1000);
  await expect(page.getByRole("heading", { name: "Lemon" })).toBeVisible();

  restore();
  await expect(page.getByRole("heading", { name: "Idol" })).toBeVisible({ timeout: 10_000 });
  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page)).toContainText(["Pretender", "Kaikai"]);
  await expect(page.getByText("เข้าห้องเสียงก่อนถึงจะควบคุมบอทได้").first()).toBeVisible();
  await expect(pause(page)).toHaveCount(0);

  // Live again, both ways.
  await inVoice(true);
  await expect(pause(page)).toBeVisible();
  await publish("Pretender", ["Kaikai"]);
  await expect(page.getByRole("heading", { name: "Pretender" })).toBeVisible();
  await expect(rows(page)).toHaveCount(1);
  heard.length = 0;
  await pause(page).click();
  await expect.poll(() => heard).toEqual(["pause"]);
  expect(await page.evaluate(() => "sameDocument" in window)).toBe(true);
});

test("a Queue Revision that skips one makes the tab read the Player once, and the next one does not (#209)", async ({
  page,
}) => {
  // Nothing the page before still asks for counts as this page's.
  await page.goto("about:blank");
  let reads = 0;
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === `/api/guilds/${GUILD}/player`) reads += 1;
  });
  await page.goto(`/guilds/${GUILD}`);
  await expect(rows(page)).toContainText(["Gurenge"]);
  // The first load, and the read that follows the socket's handshake.
  await expect.poll(() => reads).toBe(2);
  await page.waitForLoadState("networkidle");

  reads = 0;
  await publish("Lemon", ["Idol", "Pretender"], 2);
  await expect(rows(page)).toContainText(["Idol", "Pretender"]);
  await expect.poll(() => reads).toBe(1);

  await publish("Lemon", ["Pretender"]);
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText(["Pretender"]);
  await page.waitForTimeout(500);
  expect(reads).toBe(1);
});
