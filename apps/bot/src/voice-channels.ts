import type { PublishedVoiceChannelList, Requester, TextChannelList } from "@narze/shared";
import {
  ChannelType,
  type Guild,
  type GuildBasedChannel,
  PermissionFlagsBits,
  type VoiceBasedChannel,
} from "discord.js";

/** The people (not bots) in a voice channel, as the Dashboard and Listening Sessions show them. */
export function listenersOf(channel: VoiceBasedChannel): Requester[] {
  return channel.members
    .filter((m) => !m.user.bot)
    .map((m) => ({ id: m.id, name: m.displayName, avatarUrl: m.displayAvatarURL({ size: 64 }) }));
}

const everyoneSees = (channel: GuildBasedChannel): boolean =>
  Boolean(channel.permissionsFor(channel.guild.roles.everyone)?.has(PermissionFlagsBits.ViewChannel));

/**
 * What a Listening Session records about a track's voice channel (#194). Stricter than the picker
 * below: a channel hidden from one role or one person is not one every member can see.
 */
export function visibleToEveryMember(channel: VoiceBasedChannel): boolean {
  return (
    everyoneSees(channel) &&
    !channel.permissionOverwrites.cache.some((o) => o.deny.has(PermissionFlagsBits.ViewChannel))
  );
}

/**
 * The picker's view of one Guild (spec #86): voice channels every member can see, and the people
 * (not bots) in each. Hidden channels are left out, so their members are not shown to the whole
 * server through the Dashboard. The Backend is told which of these are hidden from somebody (#196).
 */
export function publicVoiceChannels(guild: Guild): PublishedVoiceChannelList {
  return guild.channels.cache
    .filter((c) => c.isVoiceBased() && everyoneSees(c))
    .map((c) => ({
      id: c.id,
      name: c.name,
      members: c.isVoiceBased() ? listenersOf(c) : [],
      visibleToEveryMember: c.isVoiceBased() && visibleToEveryMember(c),
    }));
}

/** Text channels the Bot may view and post in, in their sidebar order (#106 Music Channel picker). */
export function sendableTextChannels(guild: Guild): TextChannelList {
  const me = guild.members.me;
  if (!me) return [];
  return guild.channels.cache
    .filter(
      (c) =>
        c.type === ChannelType.GuildText &&
        Boolean(c.permissionsFor(me)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages])),
    )
    .sort((a, b) => ("position" in a && "position" in b ? a.position - b.position : 0))
    .map((c) => ({ id: c.id, name: c.name }));
}

/** The first text channel the Bot may post in: where notices go for a Dashboard-started player without a Music Channel. */
export function firstSendableTextChannel(guild: Guild): string | null {
  return sendableTextChannels(guild)[0]?.id ?? null;
}

/**
 * Runs `publish(guildId)` at most once per `ms` per Guild, with the latest state (trailing, unlike
 * v5 which dropped updates). `cancel` forgets a Guild the Bot left, so nothing is re-published for it.
 */
export function perGuildDebounce(publish: (guildId: string) => Promise<void>, ms = 1000) {
  const pending = new Map<string, ReturnType<typeof setTimeout>>();
  return {
    schedule(guildId: string): void {
      if (pending.has(guildId)) return;
      pending.set(
        guildId,
        setTimeout(() => {
          pending.delete(guildId);
          // A timer callback that throws would exit Bun; publishing is best-effort.
          publish(guildId).catch((error: unknown) =>
            console.warn(`[bot] voice channels: ${error instanceof Error ? error.message : String(error)}`),
          );
        }, ms),
      );
    },
    cancel(guildId: string): void {
      clearTimeout(pending.get(guildId));
      pending.delete(guildId);
    },
  };
}
