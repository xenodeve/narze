import { describe, expect, mock, test } from "bun:test";
import { Collection, type Guild, PermissionFlagsBits, PermissionsBitField, type VoiceBasedChannel } from "discord.js";
import { perGuildDebounce, publicVoiceChannels, visibleToEveryMember } from "../src/voice-channels";

/** A voice channel: what @everyone ends up with (null: not known), and the overwrites set on it. */
function room(everyone: bigint | null, overwrites: Array<{ id: string; deny?: bigint; allow?: bigint }> = []) {
  const channel = {
    id: "93",
    name: "Lounge",
    isVoiceBased: () => true,
    members: new Collection(),
    guild: { roles: { everyone: { id: "1" } } },
    permissionsFor: () => (everyone === null ? null : new PermissionsBitField(everyone)),
    permissionOverwrites: {
      cache: new Collection(
        overwrites.map((o) => [
          o.id,
          { id: o.id, deny: new PermissionsBitField(o.deny ?? 0n), allow: new PermissionsBitField(o.allow ?? 0n) },
        ]),
      ),
    },
  };
  return channel as unknown as VoiceBasedChannel;
}
const { ViewChannel, Connect } = PermissionFlagsBits;

describe("a voice channel every member can see (#194)", () => {
  test("is one @everyone may view and no role or person is denied", () => {
    expect(visibleToEveryMember(room(ViewChannel))).toBe(true);
    expect(visibleToEveryMember(room(ViewChannel, [{ id: "role", allow: ViewChannel, deny: Connect }]))).toBe(true);
    expect(visibleToEveryMember(room(0n, [{ id: "1", deny: ViewChannel }]))).toBe(false);
    expect(visibleToEveryMember(room(ViewChannel, [{ id: "role", deny: ViewChannel }]))).toBe(false);
    expect(visibleToEveryMember(room(ViewChannel, [{ id: "member", deny: ViewChannel }]))).toBe(false);
    expect(visibleToEveryMember(room(null))).toBe(false);
  });

  test("the picker keeps its own rule: only @everyone counts", () => {
    const guild = (channel: VoiceBasedChannel) =>
      ({ roles: channel.guild.roles, channels: { cache: new Collection([["93", channel]]) } }) as unknown as Guild;
    expect(publicVoiceChannels(guild(room(ViewChannel, [{ id: "role", deny: ViewChannel }])))).toHaveLength(1);
    expect(publicVoiceChannels(guild(room(0n)))).toEqual([]);
  });

  test("what is published says which channels are hidden from somebody (#196)", () => {
    const guild = (channel: VoiceBasedChannel) =>
      ({ roles: channel.guild.roles, channels: { cache: new Collection([["93", channel]]) } }) as unknown as Guild;
    const flag = (channel: VoiceBasedChannel) => publicVoiceChannels(guild(channel))[0]?.visibleToEveryMember;
    expect(flag(room(ViewChannel))).toBe(true);
    expect(flag(room(ViewChannel, [{ id: "role", deny: ViewChannel }]))).toBe(false);
    expect(flag(room(ViewChannel, [{ id: "member", deny: ViewChannel }]))).toBe(false);
  });
});

describe("voice:update debounce (one per Guild per second, latest state)", () => {
  test("a burst publishes once, after the window", async () => {
    const publish = mock(async () => {});
    const debounce = perGuildDebounce(publish, 30);
    debounce.schedule("1");
    debounce.schedule("1");
    debounce.schedule("2");
    expect(publish).toHaveBeenCalledTimes(0);
    await Bun.sleep(60);
    expect(publish.mock.calls.map((c) => (c as unknown[])[0])).toEqual(["1", "2"]);
  });

  test("a Guild the Bot left is not published, and a failing publish does not throw", async () => {
    const publish = mock(async (id: string) => {
      if (id === "2") throw new Error("redis down");
    });
    const debounce = perGuildDebounce(publish, 20);
    debounce.schedule("1");
    debounce.cancel("1");
    debounce.schedule("2");
    await Bun.sleep(50);
    expect(publish.mock.calls.map((c) => (c as unknown[])[0])).toEqual(["2"]);
  });
});
