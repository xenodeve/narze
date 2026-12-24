import { type ChildProcess, spawn } from "node:child_process";
import { dirname, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { setFakeDiscordUser } from "@narze/fake-discord";
import {
  Channels,
  DEFAULT_REDIS_URL,
  type GuildEvent,
  GuildEventTypes,
  type PlayerState,
  RedisKeys,
} from "@narze/shared";
import { expect, type Page, test } from "@playwright/test";
import Redis from "ioredis";
import { BUN } from "./bun-bin";
import { signInThroughPopup } from "./support";

/**
 * The three programs together (#209): this page, the Backend and the Bot's own engine (apps/bot/test/e2e-bot.ts),
 * over Redis and one Fake Lavalink. Every other spec plays the Bot itself. What is checked is what the node plays.
 */
const GUILD = "942000000000000001";
const OWNER = "499200000000000009";
const VOICE = "97";
const user = { id: "499200000000000001", username: "fah", globalName: "Fah" };
const BOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../../bot");
const NODE = { host: "127.0.0.1", port: "4610", password: "e2e" };

const redis = new Redis(process.env.REDIS_URL ?? DEFAULT_REDIS_URL);
let bot: ChildProcess;
let session = "";

/** The Bot's process, once it takes commands; its Lavalink session is how the test asks the node. */
async function startBot(): Promise<void> {
  bot = spawn(BUN, ["test/e2e-bot.ts", GUILD, OWNER, user.id, VOICE], {
    cwd: BOT_DIR,
    env: {
      ...process.env,
      LAVALINK_HOST: NODE.host,
      LAVALINK_PORT: NODE.port,
      LAVALINK_PASSWORD: NODE.password,
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
  session = await new Promise<string>((done, fail) => {
    bot.once("error", fail);
    bot.once("exit", (code) => fail(new Error(`the Bot ended with code ${code}`)));
    if (!bot.stdout) return fail(new Error("the Bot has no output"));
    createInterface({ input: bot.stdout }).on("line", (line) => {
      if (line.startsWith("ready ")) done(line.slice("ready ".length));
    });
  });
}

const askNode = (method: "GET" | "DELETE") =>
  fetch(`http://${NODE.host}:${NODE.port}/v4/sessions/${session}/players/${GUILD}`, {
    method,
    headers: { authorization: NODE.password },
  });

/** What the Lavalink node has for this server, asked as a Lavalink client asks. */
async function node(): Promise<{ title: string | null; paused: boolean; position: number }> {
  const res = await askNode("GET");
  if (!res.ok) throw new Error(`Fake Lavalink answered ${res.status}`);
  const player = (await res.json()) as { track: { info: { title: string } } | null; paused: boolean; position: number };
  return { title: player?.track?.info.title ?? null, paused: player?.paused ?? false, position: player?.position ?? 0 };
}
const plays = (title: string) => expect.poll(async () => (await node()).title).toBe(title);

/** The Queue as the Bot has it: the page moves a row before the Bot answers. */
async function queued(): Promise<string[]> {
  const raw = await redis.get(RedisKeys.playerState(GUILD));
  return raw ? (JSON.parse(raw) as PlayerState).queue.map((t) => t.title) : [];
}

async function clean(): Promise<void> {
  await redis.srem(RedisKeys.botGuilds, GUILD);
  await redis.hdel(RedisKeys.botMemberCounts, GUILD);
  await redis.hdel(RedisKeys.botGuildOwners, GUILD);
  await redis.del(
    RedisKeys.voiceStates(GUILD),
    RedisKeys.voiceChannels(GUILD),
    RedisKeys.playerState(GUILD),
    RedisKeys.playerSummary(GUILD),
  );
  // The Backend remembers the Player of an earlier try (a retry, --repeat-each).
  const gone: GuildEvent = {
    type: GuildEventTypes.playerGone,
    guildId: GUILD,
    revision: 0,
    sequence: 0,
    ts: Date.now(),
    data: null,
  };
  await redis.publish(Channels.guildEvents, JSON.stringify(gone));
}

test.beforeAll(async () => {
  await clean();
  await startBot();
});

test.afterAll(async () => {
  if (session) await askNode("DELETE");
  bot?.removeAllListeners("exit");
  if (bot?.exitCode === null) {
    const gone = new Promise((done) => bot.once("exit", done));
    bot.kill("SIGKILL");
    await gone;
  }
  await clean();
  await redis.quit();
});

const goTo = (page: Page, name: string) =>
  page.getByRole("navigation", { name: "เมนูหลัก" }).getByRole("link", { name }).click();

test("a member signs in, adds songs, plays one now, undoes it, reorders, skips and pauses, and Lavalink plays just that (#209)", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await setFakeDiscordUser(user, [{ id: GUILD, name: "Chain Club", icon: null, owner: false }]);
  await signInThroughPopup(page, "Fah");
  await page.goto(`/guilds/${GUILD}`);
  await expect(page.getByRole("heading", { name: "ยังไม่มีเพลงเล่น" })).toBeVisible();

  await goTo(page, "ค้นหา");
  const best = page.getByTestId("top-result");
  const box = page.getByRole("searchbox", { name: "ค้นหาเพลง ศิลปิน หรืออัลบั้ม" });
  // The sources come with the first words.
  await box.fill("Lemon");
  await page.getByRole("tab", { name: "YouTube Music" }).click();
  const find = async (title: string) => {
    await box.fill(title);
    await expect(best.getByRole("heading", { name: title })).toBeVisible();
  };

  // Nothing plays yet: the first song starts, in the voice channel the member is in.
  await find("Lemon");
  await best.getByRole("button", { name: "เล่นเลย" }).click();
  await plays("Lemon");
  for (const title of ["Blue Bird", "Silhouette", "Sparkle"]) {
    await find(title);
    await best.getByRole("button", { name: "เพิ่มต่อคิว" }).click();
    await expect.poll(async () => (await queued()).at(-1)).toBe(title);
  }
  await plays("Lemon");

  await find("Flower");
  await best.getByRole("button", { name: "เล่นเลย" }).click();
  await plays("Flower");
  // Not the one of the song added before, whose message may still be on its way out.
  await page.locator("p:not([inert])").getByRole("button", { name: "เลิกทำ" }).click();
  await plays("Lemon");
  // Where it was cut, not from its start.
  expect((await node()).position).toBeGreaterThan(0);

  await goTo(page, "เพลง");
  await expect(page.getByRole("heading", { name: "Lemon" })).toBeVisible();
  const rows = page.getByTestId("queue-row");
  await expect(rows).toContainText(["Blue Bird", "Silhouette", "Sparkle"]);
  await page.getByRole("button", { name: /^ย้าย Silhouette/ }).focus();
  await page.keyboard.press("ArrowUp");
  await expect(rows).toContainText(["Silhouette", "Blue Bird", "Sparkle"]);
  await expect.poll(queued).toEqual(["Silhouette", "Blue Bird", "Sparkle"]);

  await page.getByRole("button", { name: "ข้าม", exact: true }).click();
  await plays("Silhouette");
  await expect(page.getByRole("heading", { name: "Silhouette" })).toBeVisible();
  await expect(rows).toHaveCount(2);
  await expect(rows).toContainText(["Blue Bird", "Sparkle"]);

  expect((await node()).paused).toBe(false);
  await page.getByRole("button", { name: "พัก", exact: true }).click();
  await expect.poll(async () => (await node()).paused).toBe(true);
  await expect(page.getByRole("button", { name: "เล่นต่อ", exact: true })).toBeVisible();
  await plays("Silhouette");
});
