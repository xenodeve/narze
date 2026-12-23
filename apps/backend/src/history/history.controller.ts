import type { GuildSongPage } from "@narze/shared";
import {
  BadRequestException,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  Inject,
  NotFoundException,
  Param,
  Query,
} from "@nestjs/common";
import { Authenticator } from "../auth/authenticator";
import { GuildDirectory } from "../guilds/guild-directory";
import { UserStore } from "../users/user-store";
import { HistoryStore, songCursor } from "./history-store";

/** Rows asked for: 1 to 50. */
const rowsOf = (limit: string | undefined): number => Math.min(50, Math.max(1, Number.parseInt(limit ?? "", 10) || 20));

/** Listening Sessions and top-played (#108, spec #42, #84, #88), and a Guild's songs (#195, #197). */
@Controller("api")
export class HistoryController {
  constructor(
    @Inject(Authenticator) private readonly auth: Authenticator,
    @Inject(HistoryStore) private readonly history: HistoryStore,
    @Inject(UserStore) private readonly users: UserStore,
    @Inject(GuildDirectory) private readonly directory: GuildDirectory,
  ) {}

  /** The sessions I took part in, newest first (v5's live route showed every session of every Guild I was in). */
  @Get("sessions")
  async sessions(@Headers("authorization") authorization: string | undefined, @Query("q") q: string | undefined) {
    const { discordId } = await this.auth.require(authorization);
    return this.history.sessionsOf(discordId, typeof q === "string" ? q.slice(0, 100) : "");
  }

  @Get("sessions/:id")
  async session(@Headers("authorization") authorization: string | undefined, @Param("id") id: string) {
    const { discordId } = await this.auth.require(authorization);
    const session = await this.history.session(discordId, id);
    if (!session) throw new NotFoundException("no such session");
    return session;
  }

  /** `scope=me`: my plays across every Guild. `guildId`: that Guild's plays, for its members only. */
  @Get("history/top")
  async top(
    @Headers("authorization") authorization: string | undefined,
    @Query("scope") scope: string | undefined,
    @Query("guildId") guildId: string | undefined,
    @Query("limit") limit: string | undefined,
  ) {
    const rows = rowsOf(limit);
    if (guildId) {
      await this.member(authorization, guildId);
      return this.history.top(guildId, "", rows);
    }
    const { discordId } = await this.auth.require(authorization);
    if (scope === "me") return this.history.top("", discordId, rows);
    throw new NotFoundException("choose scope=me or a guildId");
  }

  /** The Guild's played songs, newest first, for its members: what was played lately (#195), and History (#197). */
  @Get("guilds/:guildId/songs")
  async songs(
    @Headers("authorization") authorization: string | undefined,
    @Param("guildId") guildId: string,
    @Query("before") before: unknown,
    @Query("limit") limit: string | undefined,
  ): Promise<GuildSongPage> {
    await this.member(authorization, guildId);
    const cursor = before === undefined ? null : songCursor(before);
    // Refused, not read as the first page: a list that loads more would start over.
    if (before !== undefined && !cursor) throw new BadRequestException("invalid cursor");
    return this.history.guildSongs(guildId, rowsOf(limit), cursor);
  }

  /** View Permission: the caller must be in this Mutual Guild. */
  private async member(authorization: string | undefined, guildId: string) {
    const { discordId } = await this.auth.require(authorization);
    const mutual = await this.directory.mutual(await this.users.guildsOf(discordId), discordId);
    if (!mutual.some((g) => g.id === guildId)) throw new ForbiddenException("not a member of this server");
    return { discordId };
  }
}
