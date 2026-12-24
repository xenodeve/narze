import { setFakeDiscordUser } from "@narze/fake-discord";
import { localSupabase } from "@narze/fake-discord/supabase-local";
import {
  Channels,
  DEFAULT_REDIS_URL,
  type GuildEvent,
  GuildEventTypes,
  type PlayerState,
  RedisKeys,
} from "@narze/shared";
import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import Redis from "ioredis";
import { signInThroughPopup } from "./support";

const G_SET = "937100000000000001";
const owner = { id: "470000000000000001", username: "jun", globalName: "Jun" };
const member = { id: "470000000000000002", username: "kai", globalName: "Kai" };
const redis = new Redis(process.env.REDIS_URL ?? DEFAULT_REDIS_URL);
const { url, secretKey } = localSupabase();
const db = createClient(url, secretKey, { auth: { persistSession: false } });
let revision = 500;

async function publishTrack(title: string): Promise<void> {
  const state: PlayerState = {
    guildId: G_SET,
    current: {
      uri: `https://music.youtube.com/watch?v=${title}`,
      source: "youtubemusic",
      title,
      author: "Narze Test",
      durationMs: 200_000,
      artworkUrl: null,
      requester: { id: owner.id, name: "Jun", avatarUrl: null },
    },
    positionMs: 0,
    syncedAt: Date.now(),
    paused: false,
    volume: 15,
    loop: "off",
    twentyFourSeven: false,
    queue: [],
    revision: ++revision,
    epoch: "settings-e2e",
    lastSeekAt: null,
    voiceChannelId: "93",
  };
  const event: GuildEvent = {
    type: GuildEventTypes.playerState,
    guildId: G_SET,
    revision: state.revision,
    sequence: state.revision,
    ts: Date.now(),
    data: state,
  };
  await redis.set(RedisKeys.playerState(G_SET), JSON.stringify(state));
  await redis.publish(Channels.guildEvents, JSON.stringify(event));
}

test.beforeAll(async () => {
  await redis.sadd(RedisKeys.botGuilds, G_SET);
  await redis.del(RedisKeys.playerState(G_SET));
  await redis.set(
    RedisKeys.textChannels(G_SET),
    JSON.stringify([
      { id: "601", name: "general" },
      { id: "602", name: "music-room" },
    ]),
  );
  await db.from("guild_settings").delete().eq("guild_id", G_SET);
  await db
    .from("guild_settings")
    .insert({ guild_id: G_SET, guild_name: "Settings Club", owner_id: owner.id, avatar: {} });
});

test.afterAll(async () => {
  await redis.srem(RedisKeys.botGuilds, G_SET);
  await redis.del(RedisKeys.textChannels(G_SET), RedisKeys.playerState(G_SET));
  await db.from("guild_settings").delete().eq("guild_id", G_SET);
  await db.from("song_sharing").delete().eq("discord_id", member.id);
  await redis.quit();
});

test("the Bot Owner changes the Music Channel and the outfit; other tabs and every avatar follow (#106)", async ({
  page,
  context,
}) => {
  await setFakeDiscordUser(owner, [{ id: G_SET, name: "Settings Club", icon: null, owner: false }]);
  await signInThroughPopup(page, "Jun");
  await page.goto(`/guilds/${G_SET}/settings`);
  const other = await context.newPage();
  await other.goto(`/guilds/${G_SET}/settings`);

  await expect(page.getByText(owner.id)).toBeVisible();
  await page.getByRole("searchbox", { name: "ค้นหาห้องข้อความ" }).fill("mus");
  await page.getByRole("radio", { name: "# music-room" }).check();
  await page.getByRole("button", { name: "บันทึก Music Channel" }).click();
  await expect(page.getByText("บันทึกแล้ว")).toBeVisible();
  await expect(other.getByRole("radio", { name: "# music-room" })).toBeChecked({ timeout: 2000 });

  await page.getByLabel("หมวก").selectOption("crown");
  await page.getByLabel("ชนิด").selectOption("cat");
  await expect(page.getByRole("switch", { name: "หูฟัง" })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("button", { name: "บันทึกชุด" }).click();
  await expect(other.getByTestId("outfit-preview")).toHaveAttribute("data-hat", "crown", { timeout: 2000 });
  // Saved again: a new message, or a screen reader says nothing (#212).
  const said = page.getByText("บันทึกแล้ว");
  await expect(said).toHaveCount(2);
  await said.last().evaluate((message) => message.setAttribute("data-first", ""));
  // In a region that was there before it, as a new one is often not read out.
  await said.last().evaluate((message) => message.parentElement?.setAttribute("data-region", ""));
  await page.getByRole("button", { name: "บันทึกชุด" }).click();
  await expect(page.locator("[data-first]")).toHaveCount(0);
  await expect(said).toHaveCount(2);
  await expect(page.locator("[role=status][data-region]")).toHaveText("บันทึกแล้ว");

  // It sits on the song page while nothing plays.
  await page.goto(`/guilds/${G_SET}`);
  await expect(page.getByTestId("now-avatar")).toHaveAttribute("data-hat", "crown");
  await expect(page.getByTestId("now-avatar")).toHaveAttribute("data-type", "cat");
});

test("a member sees the settings but cannot change them, and is told why (#106, spec #92)", async ({ page }) => {
  await setFakeDiscordUser(member, [{ id: G_SET, name: "Settings Club", icon: null, owner: false }]);
  await signInThroughPopup(page, "Kai");
  await page.goto(`/guilds/${G_SET}/settings`);
  await expect(page.getByText("เฉพาะเจ้าของเซิร์ฟเวอร์หรือ Bot Owner ที่เปลี่ยนการตั้งค่าได้")).toBeVisible();
  await expect(page.getByRole("button", { name: "บันทึกชุด" })).toBeDisabled();
});

test("now-playing notifications fire on a track change only while opted in and allowed (#106)", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["notifications"]);
  await page.addInitScript(() => {
    const shown: string[] = [];
    (window as unknown as { __shown: string[] }).__shown = shown;
    class FakeNotification {
      static permission = "granted";
      static requestPermission = async () => "granted";
      constructor(title: string, options?: { body?: string }) {
        shown.push(`${title}|${options?.body ?? ""}`);
      }
    }
    (window as unknown as { Notification: unknown }).Notification = FakeNotification;
  });
  const shown = () => page.evaluate(() => (window as unknown as { __shown: string[] }).__shown.length);
  await setFakeDiscordUser(owner, [{ id: G_SET, name: "Settings Club", icon: null, owner: false }]);
  await signInThroughPopup(page, "Jun");
  await page.goto(`/guilds/${G_SET}`);
  await publishTrack("First");
  await expect(page.getByTestId("now-title")).toHaveText("First");
  expect(await shown()).toBe(0);

  // A toggle keeps one name and reports its state through aria-pressed (#106).
  const bell = page.getByRole("button", { name: "แจ้งเตือนฉัน" });
  await expect(bell).toHaveAttribute("aria-pressed", "false");
  await bell.click();
  await expect(bell).toHaveAttribute("aria-pressed", "true");
  await publishTrack("Second");
  await expect(page.getByTestId("now-title")).toHaveText("Second");
  await expect.poll(shown).toBe(1);
  expect(await page.evaluate(() => (window as unknown as { __shown: string[] }).__shown[0])).toContain("Second");

  // On another page it still tells, once (#187).
  const menu = page.getByRole("navigation", { name: "เมนูหลัก" });
  await menu.getByRole("link", { name: "ที่ถูกใจ" }).click();
  await expect(page.getByTestId("playing-bar")).toContainText("Second");
  await publishTrack("Elsewhere");
  await expect(page.getByTestId("playing-bar")).toContainText("Elsewhere");
  await expect.poll(shown).toBe(2);
  await menu.getByRole("link", { name: "เพลง", exact: true }).click();
  await expect(page.getByTestId("now-title")).toHaveText("Elsewhere");
  await expect(bell).toHaveAttribute("aria-pressed", "true");

  await bell.click();
  await expect(bell).toHaveAttribute("aria-pressed", "false");
  await publishTrack("Third");
  await expect(page.getByTestId("now-title")).toHaveText("Third");
  await page.waitForTimeout(300);
  expect(await shown()).toBe(2);
});

test("I choose whether others see which songs I played: kept, and never shown as saved when it is not (#195)", async ({
  page,
}) => {
  await db.from("song_sharing").delete().eq("discord_id", member.id);
  await setFakeDiscordUser(member, [{ id: G_SET, name: "Settings Club", icon: null, owner: false }]);
  await signInThroughPopup(page, "Kai");
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/settings");
  const privacy = page.getByRole("main").getByRole("region", { name: "ความเป็นส่วนตัว" });
  const toggle = privacy.getByRole("switch", { name: "ให้คนในห้องเห็นเพลงที่ฉันเปิดบ่อย" });
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(
    0,
  );

  await toggle.press("Space");
  await expect(privacy.getByText("บันทึกแล้ว")).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  const { data } = await db.from("song_sharing").select("shared").eq("discord_id", member.id);
  expect(data).toEqual([{ shared: false }]);
  await page.reload();
  await expect(toggle).toHaveAttribute("aria-checked", "false");

  // The last answer stays, paler, while the next one is asked: what is under it does not move (#208).
  const saved = privacy.getByText("บันทึกแล้ว");
  const under = privacy.getByText("ปิดแล้ว ชื่อคุณจะไม่ขึ้น");
  await toggle.click();
  await expect(saved).toHaveCSS("opacity", "1");
  const there = await under.boundingBox();
  let answer = () => {};
  const held = new Promise<void>((resolve) => {
    answer = resolve;
  });
  await page.route("**/api/me/song-sharing", async (route) => {
    await held;
    await route.fallback();
  });
  await toggle.click();
  await expect(saved).toHaveCSS("opacity", "0.5");
  expect(await under.boundingBox()).toEqual(there);
  await saved.evaluate((said) => said.setAttribute("data-first", ""));
  await saved.evaluate((said) => said.parentElement?.setAttribute("data-region", ""));
  answer();
  // The same words, but a new message: a screen reader reads it out (#212).
  await expect(privacy.locator("[data-first]")).toHaveCount(0);
  await expect(privacy.locator("[role=status][data-region]")).toHaveText("บันทึกแล้ว");
  await expect(saved).toHaveCSS("opacity", "1");
  expect(await under.boundingBox()).toEqual(there);
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await page.unroute("**/api/me/song-sharing");

  // Not saved: the switch goes back to what is stored, and says so.
  const url = "**/api/me/song-sharing";
  await page.route(url, (route) => (route.request().method() === "PUT" ? route.abort() : route.fallback()));
  // The words are part of the target.
  await privacy.getByText("ให้คนในห้องเห็นเพลงที่ฉันเปิดบ่อย").click();
  await expect(privacy.getByRole("alert")).toHaveText("บันทึกไม่สำเร็จ ลองอีกครั้ง");
  await expect(toggle).toHaveAttribute("aria-checked", "false");

  // Saved, and only the answer was lost: what is stored decides what is said.
  await page.unroute(url);
  await page.route(url, async (route) => {
    if (route.request().method() !== "PUT") return route.fallback();
    await route.fetch();
    await route.abort();
  });
  await toggle.click();
  await expect(privacy.getByText("บันทึกแล้ว")).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await expect(privacy.getByRole("alert")).toHaveCount(0);
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "false");

  // Not read: no switch at all, rather than one that guesses. The save just above is over first.
  await page.unrouteAll({ behavior: "wait" });
  await page.route(url, (route) => route.abort());
  await page.reload();
  await expect(privacy.getByRole("alert")).toContainText("โหลดการตั้งค่าความเป็นส่วนตัวไม่ได้");
  await expect(toggle).toHaveCount(0);
  await page.unroute(url);
  await privacy.getByRole("button", { name: "ลองอีกครั้ง" }).click();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
});
