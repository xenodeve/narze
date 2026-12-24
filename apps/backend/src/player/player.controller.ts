import type { PermissionView, PlayerState, VoiceChannelList } from "@narze/shared";
import { Controller, Get, Headers, Inject, Param } from "@nestjs/common";
import { GuildDirectory, permissionView } from "../guilds/guild-directory";
import { Membership } from "../guilds/membership";
import { PlayerCache } from "./player-cache";

/** Read-only Player State for the Dashboard (#100); control lands in #101. */
@Controller("api/guilds/:guildId")
export class PlayerController {
  constructor(
    @Inject(Membership) private readonly membership: Membership,
    @Inject(GuildDirectory) private readonly directory: GuildDirectory,
    @Inject(PlayerCache) private readonly cache: PlayerCache,
  ) {}

  /** View Permission: any member of a Mutual Guild may read its Player State (CONTEXT.md). */
  @Get("player")
  async state(
    @Headers("authorization") authorization: string | undefined,
    @Param("guildId") guildId: string,
  ): Promise<{ state: PlayerState | null; now: number; permission: PermissionView }> {
    const { discordId, guild } = await this.membership.require(authorization, guildId);
    const [state, permission] = await Promise.all([
      this.cache.get(guildId),
      this.directory.permission(discordId, guild),
    ]);
    const voice = permission.canControl ? undefined : await this.directory.openVoiceName(guildId, permission.botVoice);
    // `now` lets the client place `syncedAt` on its own clock before interpolating (spec #103).
    return { state, now: Date.now(), permission: permissionView(permission, voice) };
  }

  /** The Guild's voice channels with members, for the picker (spec #86). */
  @Get("voice-channels")
  async voiceChannels(
    @Headers("authorization") authorization: string | undefined,
    @Param("guildId") guildId: string,
  ): Promise<VoiceChannelList> {
    await this.membership.require(authorization, guildId);
    return this.directory.voiceChannelList(guildId);
  }
}
