import { ForbiddenException, Inject, Injectable } from "@nestjs/common";
import { Authenticator } from "../auth/authenticator";
import { type StoredGuild, UserStore } from "../users/user-store";
import { GuildDirectory } from "./guild-directory";

/** View Permission (CONTEXT.md): who may read a Guild's songs, Player and settings over REST. */
@Injectable()
export class Membership {
  constructor(
    @Inject(Authenticator) private readonly auth: Authenticator,
    @Inject(UserStore) private readonly users: UserStore,
    @Inject(GuildDirectory) private readonly directory: GuildDirectory,
  ) {}

  /** The caller, who must be in this Mutual Guild; anyone else is refused. */
  async require(
    authorization: string | undefined,
    guildId: string,
  ): Promise<{ discordId: string; guild: StoredGuild }> {
    const { discordId } = await this.auth.require(authorization);
    const mutual = await this.directory.mutual(await this.users.guildsOf(discordId), discordId);
    const guild = mutual.find((g) => g.id === guildId);
    if (!guild) throw new ForbiddenException("not a member of this server");
    return { discordId, guild };
  }
}
