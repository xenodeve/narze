import { beforeEach, describe, expect, mock, test } from "bun:test";
import { DEFAULT_OUTFIT, type GuildSettings, type Track } from "@narze/shared";
import { ChannelType, Client, Collection, MessageFlags, PermissionFlagsBits, PermissionsBitField } from "discord.js";
import { handleInteractions, type InteractionOptions } from "../src/discord/interactions";
import type { Music } from "../src/music/music";
import { createGuildSettings, type SettingsStore } from "../src/settings/guild-settings";

const GUILD = "966000000000000001";
const SERVER_OWNER = "1";
const BOT_OWNER = "2";
const MANAGER = "3";
const VOICE = "70";
const TEXT = "71";
const CLOSED_TEXT = "72";
const { ViewChannel, Connect, Speak, SendMessages, ManageChannels, ManageGuild, Administrator } = PermissionFlagsBits;
const PRIVATE = MessageFlags.Ephemeral;

interface Shown {
  content?: string;
  flags?: number;
  description?: string;
  buttons?: Array<{ id: string; disabled: boolean }>;
}
/** What Discord would show of a message the Bot sent. */
// biome-ignore lint/suspicious/noExplicitAny: the many shapes discord.js takes
const shown = (m: any): Shown => ({
  content: m.content,
  flags: m.flags,
  description: m.embeds?.[0]?.data.description,
  // biome-ignore lint/suspicious/noExplicitAny: a builder's inside
  buttons: m.components?.[0]?.components.map((b: any) => ({ id: b.data.custom_id, disabled: b.data.disabled })),
});

let client: Client;
let music: { [K in "play" | "status" | "suggest" | "setVolume"]: ReturnType<typeof mock> };
let rows: Map<string, GuildSettings>;
let settingsChanged: ReturnType<typeof mock>;
let ready: boolean;
/** What the Bot may do in the voice channel, who is in it, and how many fit. */
let voice: { bot: bigint; members: number; limit: number };

const store: SettingsStore = {
  get: async (guildId) => rows.get(guildId) ?? null,
  ensure: async ({ guildId, guildName, ownerId }) => {
    rows.set(guildId, { guildId, guildName, ownerId, musicChannelId: null, avatar: DEFAULT_OUTFIT });
  },
  setMusicChannel: async (guildId, musicChannelId) => {
    const row = rows.get(guildId);
    if (row) rows.set(guildId, { ...row, musicChannelId });
  },
};

const track = (title: string): Track => ({
  uri: `https://music.youtube.com/watch?v=${title}`,
  source: "youtubemusic",
  title,
  author: "Artist",
  durationMs: 200_000,
  artworkUrl: null,
  requester: { id: "9", name: "Dee", avatarUrl: null },
});
const playing = (queued: number) => ({
  voiceChannelId: VOICE,
  current: track("Lemon"),
  playing: true,
  paused: false,
  queue: Array.from({ length: queued }, (_, i) => track(`Song${i + 1}`)),
});

beforeEach(() => {
  // Never logged in: only its events are used.
  client = new Client({ intents: [] });
  ready = true;
  voice = { bot: ViewChannel | Connect | Speak, members: 1, limit: 0 };
  rows = new Map([
    [GUILD, { guildId: GUILD, guildName: "Club", ownerId: BOT_OWNER, musicChannelId: null, avatar: DEFAULT_OUTFIT }],
  ]);
  settingsChanged = mock(async () => {});
  music = {
    play: mock(async () => ({ kind: "started", track: track("Lemon") })),
    status: mock(() => null),
    suggest: mock(async () => []),
    setVolume: mock(async () => true),
  };
});

const listen = (options: InteractionOptions = {}) =>
  handleInteractions(client, music as unknown as Music, () => ready, {
    settings: createGuildSettings(store),
    settingsChanged,
    ...options,
  });

function guild() {
  const me = { id: "bot" };
  const channel = (id: string, type: ChannelType, bot: () => bigint) => ({
    id,
    type,
    isVoiceBased: () => type === ChannelType.GuildVoice,
    permissionsFor: (who: unknown) => (who === me ? new PermissionsBitField(bot()) : null),
    get userLimit() {
      return voice.limit;
    },
    get members() {
      return { size: voice.members };
    },
  });
  const channels = [
    channel(VOICE, ChannelType.GuildVoice, () => voice.bot),
    channel(TEXT, ChannelType.GuildText, () => ViewChannel | SendMessages),
    channel(CLOSED_TEXT, ChannelType.GuildText, () => ViewChannel),
  ];
  return {
    id: GUILD,
    name: "Club",
    ownerId: SERVER_OWNER,
    members: { me },
    channels: { cache: new Collection(channels.map((c) => [c.id, c] as const)) },
  };
}

/** One use of a slash command, and everything Discord would have shown for it, in order. */
async function use(
  commandName: string,
  { user = "9", options = {}, inVoice = VOICE as string | null, may = 0n }: Partial<Use> = {},
) {
  const answers: Array<[how: string, message: Shown]> = [];
  const say = (how: string) => async (m: unknown) => void answers.push([how, shown(m)]);
  let collect: (click: unknown) => Promise<void> = async () => {};
  let ended = () => {};
  const collector = {
    on: (event: string, listener: never) => {
      if (event === "collect") collect = listener;
      else ended = listener;
    },
    stop: mock(() => ended()),
  };
  const interaction = {
    commandName,
    commandId: "c1",
    channelId: TEXT,
    createdTimestamp: Date.now(),
    client,
    guild: guild(),
    user: { id: user, tag: `user${user}`, displayAvatarURL: () => "https://avatar.test/a.png" },
    member: { displayName: `User ${user}`, voice: { channelId: inVoice, channel: null } },
    memberPermissions: new PermissionsBitField(may),
    options: { get: (name: string) => (name in options ? { value: options[name] } : null) },
    isAutocomplete: () => false,
    isChatInputCommand: () => true,
    inCachedGuild: () => true,
    deferred: false,
    replied: false,
    async deferReply() {
      interaction.deferred = true;
      answers.push(["defer", {}]);
    },
    async reply(m: unknown) {
      interaction.replied = true;
      await say("reply")(m);
      return { resource: { message: { createMessageComponentCollector: () => collector } } };
    },
    deleteReply: async () => void answers.push(["delete", {}]),
    followUp: say("followUp"),
    editReply: say("edit"),
  };
  await run(interaction);
  /** Somebody presses a button under the reply. */
  const click = async (customId: string, by: string) => {
    const seen: Array<[string, Shown]> = [];
    await collect({
      customId,
      user: { id: by },
      reply: async (m: unknown) => void seen.push(["reply", shown(m)]),
      update: async (m: unknown) => void seen.push(["update", shown(m)]),
    });
    return seen;
  };
  return { answers, click, stop: collector.stop };
}
interface Use {
  user: string;
  options: Record<string, string>;
  inVoice: string | null;
  may: bigint;
}

/** The handler is async and the client does not wait for it: run what it registered and wait. */
async function run(interaction: unknown): Promise<void> {
  for (const listener of client.listeners("interactionCreate")) await listener(interaction as never);
}

const setTo = () => rows.get(GUILD)?.musicChannelId ?? null;

describe("/setchannel through the real handler (#209, spec #12, ADR-0008)", () => {
  beforeEach(() => listen());

  test("Manage Server, or even Administrator, is not enough: refused privately, nothing saved, nobody told", async () => {
    for (const may of [ManageGuild, Administrator]) {
      const { answers } = await use("setchannel", { user: MANAGER, may, options: { channel: TEXT } });
      expect(answers).toEqual([["reply", expect.objectContaining({ flags: PRIVATE })]]);
      expect(answers[0]?.[1].description).toContain("เฉพาะเจ้าของเซิร์ฟเวอร์หรือ Bot Owner");
    }
    expect(setTo()).toBeNull();
    expect(settingsChanged).not.toHaveBeenCalled();
  });

  test("somebody who may not cannot clear it either", async () => {
    rows.set(GUILD, { ...(rows.get(GUILD) as GuildSettings), musicChannelId: TEXT });
    await use("setchannel", { user: MANAGER, may: ManageGuild });
    expect(setTo()).toBe(TEXT);
    expect(settingsChanged).not.toHaveBeenCalled();
  });

  for (const [who, user] of [
    ["the Server Owner", SERVER_OWNER],
    ["the Bot Owner", BOT_OWNER],
  ] as const) {
    test(`${who} sets it and clears it, and the Dashboard is told once each time`, async () => {
      const { answers } = await use("setchannel", { user, options: { channel: TEXT } });
      expect(answers).toEqual([["reply", expect.objectContaining({ flags: PRIVATE })]]);
      expect(answers[0]?.[1].description).toContain(`<#${TEXT}> สำเร็จ`);
      expect(setTo()).toBe(TEXT);
      expect(settingsChanged.mock.calls).toEqual([[GUILD]]);
      await use("setchannel", { user });
      expect(setTo()).toBeNull();
      expect(settingsChanged).toHaveBeenCalledTimes(2);
    });
  }

  test("a channel the Bot cannot post in, a voice channel, or one that is gone is refused and not saved", async () => {
    for (const channel of [CLOSED_TEXT, VOICE, "404"]) {
      const { answers } = await use("setchannel", { user: SERVER_OWNER, options: { channel } });
      expect(answers[0]?.[1]).toMatchObject({ flags: PRIVATE });
      expect(answers[0]?.[1].description).toContain(`<#${channel}> ไม่ได้`);
    }
    expect(setTo()).toBeNull();
    expect(settingsChanged).not.toHaveBeenCalled();
  });

  test("a Guild the Bot never recorded: a member's try does not make that member an owner", async () => {
    rows.clear();
    const { answers } = await use("setchannel", { user: MANAGER, may: ManageGuild, options: { channel: TEXT } });
    expect(answers[0]?.[1].description).toContain("เฉพาะเจ้าของเซิร์ฟเวอร์หรือ Bot Owner");
    expect(rows.get(GUILD)).toMatchObject({ ownerId: SERVER_OWNER, musicChannelId: null });
  });

  test("the answer does not wait for the Dashboard to be told (Redis away) (#211)", async () => {
    settingsChanged.mockImplementation(() => new Promise(() => {}));
    const { answers } = await use("setchannel", { user: SERVER_OWNER, options: { channel: TEXT } });
    expect(answers[0]?.[1].description).toContain("สำเร็จ");
  }, 1000);

  test("saved but the Dashboard cannot be told (Redis down): still a success", async () => {
    settingsChanged.mockImplementation(async () => Promise.reject(new Error("redis down")));
    const { answers } = await use("setchannel", { user: SERVER_OWNER, options: { channel: TEXT } });
    expect(answers[0]?.[1].description).toContain("สำเร็จ");
    expect(setTo()).toBe(TEXT);
  });
});

describe("/play through the real handler (#209, spec #11, #14)", () => {
  beforeEach(() => listen());
  const play = () => use("play", { options: { query: "lemon" } });

  test("the song goes to the member's channel as that member, and the answer is public", async () => {
    const { answers } = await play();
    expect(music.play).toHaveBeenCalledTimes(1);
    expect(music.play.mock.calls[0]?.[0]).toMatchObject({
      guildId: GUILD,
      voiceChannelId: VOICE,
      textChannelId: TEXT,
      query: "lemon",
      requester: { id: "9", name: "User 9" },
    });
    expect(answers.map(([how]) => how)).toEqual(["defer", "edit"]);
    expect(answers[1]?.[1].description).toContain("Lemon");
  });

  for (const [why, change] of [
    ["may not see the channel", { bot: Connect | Speak }],
    ["may not connect", { bot: ViewChannel | Speak }],
    ["may not speak", { bot: ViewChannel | Connect }],
    ["finds the channel full", { members: 5, limit: 5 }],
  ] as const) {
    test(`a Bot that ${why} says so privately and plays nothing`, async () => {
      voice = { ...voice, ...change };
      const { answers } = await play();
      expect(music.play).not.toHaveBeenCalled();
      // The public "thinking" goes away first: a deferred reply cannot turn private.
      expect(answers.map(([how]) => how)).toEqual(["defer", "delete", "followUp"]);
      expect(answers[2]?.[1]).toMatchObject({ flags: PRIVATE });
      expect(answers[2]?.[1].description).toContain(`บอทไม่มีอำนาจเปิดเพลงในห้อง <#${VOICE}>`);
    });
  }

  test("a full channel is no obstacle to a Bot that manages channels, nor a nearly full one to any Bot", async () => {
    voice = { bot: voice.bot | ManageChannels, members: 5, limit: 5 };
    await play();
    voice = { bot: ViewChannel | Connect | Speak, members: 4, limit: 5 };
    await play();
    expect(music.play).toHaveBeenCalledTimes(2);
  });

  test("a member in no voice channel is told to join one", async () => {
    const { answers } = await use("play", { options: { query: "lemon" }, inVoice: null });
    expect(answers.at(-1)?.[1]).toMatchObject({ flags: PRIVATE, description: "> `❌` กรุณาเข้าห้องเสียงด้วย" });
    expect(music.play).not.toHaveBeenCalled();
  });

  test("while Lavalink is away the answer is that the Bot is not ready", async () => {
    ready = false;
    const { answers } = await play();
    expect(answers).toEqual([["reply", { content: expect.stringContaining("not ready"), flags: PRIVATE }]]);
    expect(music.play).not.toHaveBeenCalled();
  });
});

describe("/queue's pages through the real handler (#209, spec #8)", () => {
  beforeEach(() => listen());
  const buttons = (prev: boolean, next: boolean) => [
    { id: "queue_prev", disabled: !prev },
    { id: "queue_page_info", disabled: true },
    { id: "queue_next", disabled: !next },
  ];

  test("whoever ran it turns the pages; somebody else is refused privately and the page stays", async () => {
    music.status.mockImplementation(() => playing(25));
    const { answers, click } = await use("queue", { user: "9" });
    expect(answers).toHaveLength(1);
    expect(answers[0]?.[1].description).toContain("Song10");
    expect(answers[0]?.[1].buttons).toEqual(buttons(false, true));

    expect(await click("queue_next", "8")).toEqual([
      ["reply", expect.objectContaining({ content: "คุณไม่สามารถใช้ปุ่มนี้ได้", flags: PRIVATE })],
    ]);
    const [second] = await click("queue_next", "9");
    expect(second?.[0]).toBe("update");
    expect(second?.[1].description).toContain("Song11");
    expect(second?.[1].description).not.toContain("Song21");
    expect(second?.[1].buttons).toEqual(buttons(true, true));
    const [third] = await click("queue_next", "9");
    expect(third?.[1].description).toContain("Song25");
    expect(third?.[1].buttons).toEqual(buttons(true, false));
    const [back] = await click("queue_prev", "9");
    expect(back?.[1].description).toContain("Song11");
  });

  test("the music stopped meanwhile: the next press says so and the buttons go", async () => {
    music.status.mockImplementation(() => playing(25));
    const { click, stop } = await use("queue", { user: "9" });
    music.status.mockImplementation(() => null);
    const [pressed] = await click("queue_next", "9");
    expect(pressed?.[1]).toMatchObject({ description: "> `❌` ไม่มีเพลงกำลังเล่นแล้ว" });
    expect(pressed?.[1].buttons).toBeUndefined();
    expect(stop).toHaveBeenCalledTimes(1);
  });

  test("one page has no buttons", async () => {
    music.status.mockImplementation(() => playing(3));
    const { answers } = await use("queue");
    expect(answers).toHaveLength(1);
    expect(answers[0]?.[1].buttons).toBeUndefined();
  });
});

describe("a command that fails still answers (#209)", () => {
  beforeEach(() => listen());

  test("before a reply it is a private reply, after a deferred one a private follow-up", async () => {
    music.play.mockImplementation(async () => Promise.reject(new Error("boom")));
    const play = await use("play", { options: { query: "lemon" } });
    expect(play.answers.map(([how]) => how)).toEqual(["defer", "followUp"]);
    expect(play.answers[1]?.[1]).toMatchObject({ content: expect.stringContaining("error"), flags: PRIVATE });

    music.status.mockImplementation(() => {
      throw new Error("boom");
    });
    const queue = await use("queue");
    expect(queue.answers).toEqual([["reply", { content: expect.stringContaining("error"), flags: PRIVATE }]]);
  });
});

test("autocomplete goes to its command, at most 25 answers, and one that fails is silent (#209)", async () => {
  listen();
  const respond = mock(async () => {});
  const typed = {
    commandName: "play",
    client,
    guild: guild(),
    user: { id: "9", displayAvatarURL: () => "" },
    member: { displayName: "Dee", voice: { channelId: VOICE } },
    options: { get: () => null, getFocused: () => ({ name: "query", value: "lem" }) },
    isAutocomplete: () => true,
    isChatInputCommand: () => false,
    inCachedGuild: () => true,
    respond,
  };
  music.suggest.mockImplementation(async () => Array.from({ length: 30 }, (_, i) => ({ name: `${i}`, value: `${i}` })));
  await run(typed);
  expect(music.suggest).toHaveBeenCalledWith("lem");
  expect((respond.mock.calls[0] as unknown as [unknown[]])[0]).toHaveLength(25);
  music.suggest.mockImplementation(async () => Promise.reject(new Error("no node")));
  await run(typed);
  expect(respond).toHaveBeenCalledTimes(1);
});
