import { setFakeDiscordUser } from "@narze/fake-discord";
import {
  Channels,
  DEFAULT_REDIS_URL,
  type PlayerCommand,
  PlayerCommandSchema,
  type PlayerState,
  RedisKeys,
} from "@narze/shared";
import { type Browser, type BrowserContext, expect, type Page, test } from "@playwright/test";
import Redis from "ioredis";
import { signInThroughPopup } from "./support";

const GUILD = "933000000000000001";
const VOICE = "93";
const owner = { id: "430000000000000001", username: "vocalowner", globalName: "Vera" };
const member = { id: "430000000000000002", username: "vocalmember", globalName: "Mika" };
const url = process.env.REDIS_URL ?? DEFAULT_REDIS_URL;
const redis = new Redis(url);
const bot = new Redis(url);
const commands: PlayerCommand[] = [];

const playing: PlayerState = {
  guildId: GUILD,
  current: {
    uri: "https://music.youtube.com/watch?v=lemon",
    source: "youtubemusic",
    title: "Lemon",
    author: "Kenshi Yonezu",
    durationMs: 255_000,
    artworkUrl: null,
    requester: { id: owner.id, name: "Vera", avatarUrl: null },
  },
  positionMs: 10_000,
  syncedAt: Date.now(),
  paused: false,
  volume: 15,
  loop: "off",
  twentyFourSeven: false,
  queue: [],
  revision: 5000,
  epoch: "voice-e2e",
  lastSeekAt: null,
  voiceChannelId: VOICE,
};

/** A recognizer that "hears" window.__say a moment after start (#113: no microphone in CI). */
const FAKE_SPEECH = `
  window.__say = "";
  window.__delay = 50;
  class FakeRecognition {
    finish(withResult) {
      clearTimeout(this.timer);
      if (withResult) {
        const result = [{ transcript: window.__say }];
        result.isFinal = true;
        this.onresult && this.onresult({ resultIndex: 0, results: [result] });
      }
      this.onend && this.onend();
    }
    start() { this.timer = setTimeout(() => this.finish(true), window.__delay); }
    // Like Chrome: stop() still delivers what was heard; abort() throws it away.
    stop() { this.finish(true); }
    abort() { this.finish(false); }
  }
  window.SpeechRecognition = FakeRecognition;
  window.webkitSpeechRecognition = FakeRecognition;
`;
const NO_SPEECH = "delete window.SpeechRecognition; delete window.webkitSpeechRecognition;";

const contexts: BrowserContext[] = [];

test.afterEach(async () => {
  await Promise.all(contexts.splice(0).map((context) => context.close()));
});

async function pageFor(
  browser: Browser,
  user: typeof owner,
  script: string,
): Promise<{ page: Page; errors: string[] }> {
  const context = await browser.newContext();
  contexts.push(context);
  await context.addInitScript(script);
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // A part that breaks is kept to its place, and only the console has its error (#227). A refused request is there
  // too, and is not one.
  page.on("console", (m) => {
    if (m.type() === "error" && !m.text().startsWith("Failed to load resource")) errors.push(m.text());
  });
  await setFakeDiscordUser(user, [{ id: GUILD, name: "Voice Room", icon: null, owner: user === owner }]);
  await signInThroughPopup(page, user.globalName);
  await page.goto(`/guilds/${GUILD}`);
  await expect(page.getByTestId("toggle-pause").or(page.getByTestId("control-reason")).first()).toBeVisible();
  // The microphone is at the end of a search field (#207); this page has one at every size.
  await page.goto("/search");
  return { page, errors };
}

const say = async (page: Page, text: string) => {
  await page.evaluate((t) => {
    (window as unknown as { __say: string }).__say = t;
  }, text);
  await page.getByRole("button", { name: "สั่งด้วยเสียง" }).click();
};

test.beforeAll(async () => {
  await redis.sadd(RedisKeys.botGuilds, GUILD);
  await redis.del(RedisKeys.voiceStates(GUILD));
  await redis.set(RedisKeys.playerState(GUILD), JSON.stringify(playing));
  await redis.set(
    RedisKeys.playerSummary(GUILD),
    JSON.stringify({ playing: true, queueLength: 0, voiceChannelId: VOICE }),
  );
  await bot.subscribe(Channels.botCommands);
  bot.on("message", (_c, raw) => {
    const cmd = PlayerCommandSchema.parse(JSON.parse(raw));
    // bot:commands is shared by every spec's pages: count only this spec's guild.
    if (cmd.guildId !== GUILD) return;
    commands.push(cmd);
    void redis.publish(Channels.botCommandResults, JSON.stringify({ id: cmd.id, ok: true }));
  });
});

test.afterAll(async () => {
  await redis.srem(RedisKeys.botGuilds, GUILD);
  await redis.del(RedisKeys.playerState(GUILD), RedisKeys.playerSummary(GUILD), RedisKeys.voiceStates(GUILD));
  await bot.quit();
  await redis.quit();
});

test("a browser without speech recognition says so, with no errors (#113 AC2)", async ({ browser }) => {
  const { page, errors } = await pageFor(browser, owner, NO_SPEECH);
  await expect(page.getByTestId("voice-unsupported")).toHaveText("สั่งด้วยเสียงไม่ได้ในเบราว์เซอร์นี้");
  await expect(page.getByRole("button", { name: "สั่งด้วยเสียง" })).toHaveCount(0);
  // The buttons stay: voice is never the only path.
  await expect(page.getByTestId("toggle-pause")).toBeVisible();
  expect(errors).toEqual([]);
});

test("a refused command says why; an allowed one reaches the Bot (#113)", async ({ browser }) => {
  const mika = await pageFor(browser, member, FAKE_SPEECH);
  await say(mika.page, "ข้ามเพลงครับ");
  const sheet = mika.page.getByRole("dialog", { name: "สั่งด้วยเสียง" });
  await expect(sheet.getByTestId("voice-heard")).toHaveText("ข้ามเพลงครับ");
  // AC3: Mika is not in voice; Control Permission refuses, and the sheet says why.
  await expect(sheet.getByTestId("voice-outcome")).toHaveText("เข้าห้องเสียงก่อนถึงจะควบคุมบอทได้");
  await sheet.getByRole("button", { name: "ปิด" }).click();
  await expect(sheet).toBeHidden();

  await mika.page.context().close();

  const vera = await pageFor(browser, owner, FAKE_SPEECH);
  await say(vera.page, "เสียงสี่สิบ");
  await expect(vera.page.getByTestId("voice-outcome")).toHaveText("ตั้งเสียงเป็น 40 แล้ว");
  expect(commands.at(-1)?.command).toEqual({ action: "volume", volume: 40 });
  await say(vera.page, "ทำกับข้าวให้หน่อย");
  await expect(vera.page.getByTestId("voice-outcome")).toContainText('ไม่เข้าใจ "ทำกับข้าวให้หน่อย"');
  expect(mika.errors).toEqual([]);
  expect(vera.errors).toEqual([]);
});

test("on a phone held sideways the sheet stays above the bottom menu, and its close button is reachable (#185)", async ({
  browser,
}) => {
  const vera = await pageFor(browser, owner, FAKE_SPEECH);
  await vera.page.setViewportSize({ width: 740, height: 340 });
  await say(vera.page, "เสียงสี่สิบ");
  const sheet = vera.page.getByRole("dialog", { name: "สั่งด้วยเสียง" });
  await expect(vera.page.getByTestId("voice-outcome")).toHaveText("ตั้งเสียงเป็น 40 แล้ว");
  const menu = await vera.page.getByRole("navigation", { name: "เมนูหลัก" }).boundingBox();
  const box = await sheet.boundingBox();
  expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(menu?.y ?? 0);
  await sheet.getByRole("button", { name: "ปิด" }).click();
  await expect(sheet).toBeHidden();
});

test("closing the sheet mid-sentence sends nothing (#113 scrutinize B1)", async ({ browser }) => {
  const vera = await pageFor(browser, owner, FAKE_SPEECH);
  await vera.page.evaluate(() => {
    (window as unknown as { __delay: number }).__delay = 5000;
  });
  const before = commands.length;
  // Started from the keyboard: a mouse press that a loaded machine stretches past 300 ms counts as
  // hold-to-talk, and releasing a hold sends what was heard. This test is about cancelling.
  const sayByKey = async (text: string) => {
    await vera.page.evaluate((t) => {
      (window as unknown as { __say: string }).__say = t;
    }, text);
    await vera.page.getByRole("button", { name: "สั่งด้วยเสียง" }).focus();
    await vera.page.keyboard.press("Enter");
  };
  await sayByKey("ข้าม");
  const sheet = vera.page.getByRole("dialog", { name: "สั่งด้วยเสียง" });
  await expect(sheet).toBeVisible();
  await sheet.getByRole("button", { name: "ปิด" }).click();
  await expect(sheet).toBeHidden();
  // Escape on the pill cancels too.
  await sayByKey("ข้าม");
  await expect(sheet).toBeVisible();
  await vera.page.keyboard.press("Escape");
  await vera.page.waitForTimeout(500);
  expect(commands.length).toBe(before);
  expect(vera.errors).toEqual([]);
});
