import { Channels } from "@narze/shared";
import type Redis from "ioredis";
import type { createGuildRegistry, GuildVoiceSnapshot } from "./guild-registry";
import type { Music } from "./music/music";
import type { PlayerPublisher } from "./music/player-state";

export interface RedisWatchOptions {
  redis: Redis;
  registry: Pick<ReturnType<typeof createGuildRegistry>, "replace">;
  publisher: Pick<PlayerPublisher, "sweep">;
  music: Pick<Music, "guildIds" | "republish">;
  /** Every Guild as Discord has it now; null until Discord is ready, which writes everything itself. */
  guilds: () => GuildVoiceSnapshot[] | null;
  /** The voice and text channels of every Guild. */
  channels: () => Promise<unknown>;
  log?: Pick<Console, "log" | "warn">;
}

/**
 * Redis was away and is back (#209). What the Bot published meanwhile was refused, and a Redis without a
 * save comes back empty, so everything the Bot keeps there is written again and the Backend is told. For a
 * client that is connected already: its first "ready" is not a return.
 */
export function watchRedis({
  redis,
  registry,
  publisher,
  music,
  guilds,
  channels,
  log = console,
}: RedisWatchOptions): void {
  async function writeAgain(): Promise<void> {
    const now = guilds();
    if (!now) return;
    await registry.replace(now);
    // A Player that left meanwhile is gone for the Dashboard too.
    await publisher.sweep((guildId) => music.guildIds().includes(guildId));
    await Promise.all([music.republish(), channels()]);
    await redis.publish(Channels.botKeysWritten, "");
    log.log("[bot] redis is back; Players and servers are published again");
  }
  redis.on("ready", () => void writeAgain().catch((error: Error) => log.warn(`[bot] redis return: ${error.message}`)));
}
