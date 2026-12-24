import { type GuildSummary, type PlayPermission, type SongSharing, SongSharingSchema } from "@narze/shared";
import {
  BadGatewayException,
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  Inject,
  Post,
  Put,
} from "@nestjs/common";
import { z } from "zod";
import { Authenticator } from "../auth/authenticator";
import { DiscordApi, guildIconUrl } from "../discord/discord-api";
import { GuildDirectory } from "../guilds/guild-directory";
import { PlayerCache } from "../player/player-cache";
import { UserStore } from "../users/user-store";

const SyncBodySchema = z.object({ providerToken: z.string().min(1) });

/** The signed-in user's own data. Identity always comes from the bearer token (ADR-0005). */
@Controller("api/me")
export class MeController {
  constructor(
    @Inject(Authenticator) private readonly auth: Authenticator,
    @Inject(DiscordApi) private readonly discord: DiscordApi,
    @Inject(UserStore) private readonly store: UserStore,
    @Inject(GuildDirectory) private readonly directory: GuildDirectory,
    @Inject(PlayerCache) private readonly players: PlayerCache,
  ) {}

  /**
   * Called once after sign-in with the Discord token Supabase Auth hands the Dashboard. The token
   * must belong to the signed-in user, so nobody can store another user's guild list as their own.
   */
  @Post("sync")
  @HttpCode(204)
  async sync(@Headers("authorization") authorization: string | undefined, @Body() body: unknown): Promise<void> {
    const identity = await this.auth.require(authorization);
    const parsed = SyncBodySchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException("providerToken is required");
    const [owner, guilds] = await Promise.all([
      this.discord.me(parsed.data.providerToken),
      this.discord.guilds(parsed.data.providerToken),
    ]);
    if (owner?.id !== identity.discordId) throw new ForbiddenException("the Discord token belongs to another user");
    if (!guilds) throw new BadGatewayException("Discord did not return the guild list; the stored one is kept");
    await this.store.upsertUser(identity);
    await this.store.replaceGuilds(
      identity.discordId,
      guilds.map((g) => ({ id: g.id, name: g.name, iconUrl: guildIconUrl(g), isOwner: g.owner })),
    );
  }

  /** Spec #91: for the server picker, whether each Mutual Guild lets the user play, and why. */
  @Get("play-permissions")
  async playPermissions(@Headers("authorization") authorization: string | undefined): Promise<PlayPermission[]> {
    const { discordId } = await this.auth.require(authorization);
    const mutual = await this.directory.mutual(await this.store.guildsOf(discordId), discordId);
    return Promise.all(
      mutual.map(async (guild) => {
        const { canControl, reason } = await this.directory.permission(discordId, guild);
        return { guildId: guild.id, name: guild.name, iconUrl: guild.iconUrl ?? null, canPlay: canControl, reason };
      }),
    );
  }

  /** My own song sharing (#195). There is no way to name another user: identity is the token's. */
  @Get("song-sharing")
  async songSharing(@Headers("authorization") authorization: string | undefined): Promise<SongSharing> {
    const { discordId } = await this.auth.require(authorization);
    return { shared: await this.store.sharesSongs(discordId) };
  }

  @Put("song-sharing")
  async setSongSharing(
    @Headers("authorization") authorization: string | undefined,
    @Body() body: unknown,
  ): Promise<SongSharing> {
    const { discordId } = await this.auth.require(authorization);
    const change = SongSharingSchema.safeParse(body);
    if (!change.success) throw new BadRequestException("shared must be true or false");
    await this.store.setSharesSongs(discordId, change.data.shared);
    return change.data;
  }

  @Get("guilds")
  async guilds(@Headers("authorization") authorization: string | undefined): Promise<GuildSummary[]> {
    const { discordId } = await this.auth.require(authorization);
    const mutual = await this.directory.mutual(await this.store.guildsOf(discordId), discordId);
    return this.directory.summaries(discordId, mutual);
  }

  /**
   * Which of the user's Mutual Guilds have a current song, a paused one included (#199). Everyone's own
   * list, an Admin's too: a Guild they are not in is never named.
   */
  @Get("playing")
  async playing(@Headers("authorization") authorization: string | undefined): Promise<string[]> {
    const { discordId } = await this.auth.require(authorization);
    const mutual = await this.directory.mutual(await this.store.guildsOf(discordId), discordId);
    const states = await Promise.all(mutual.map((guild) => this.players.get(guild.id)));
    return mutual.flatMap((guild, i) => (states[i]?.current ? [guild.id] : []));
  }
}
