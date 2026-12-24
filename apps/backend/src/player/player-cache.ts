import { type PlayerState, PlayerStateSchema, parseJson, RedisKeys } from "@narze/shared";
import { Inject, Injectable } from "@nestjs/common";
import type Redis from "ioredis";
import { REDIS } from "../tokens";

/** Guilds kept in memory; the least recently used is dropped first. */
const CAPACITY = 500;

/**
 * Hot Cache tier 1 (ADR-0006): an in-process LRU of Player States in front of the Redis keys the
 * Bot writes. Guild events keep it current, so a page load costs no Redis read once a Guild has
 * played, and never a call to the Bot. Never authoritative: a miss falls back to Redis.
 */
@Injectable()
export class PlayerCache {
  /** Map iteration order is insertion order, so re-inserting on use makes the first key the LRU. */
  private readonly entries = new Map<string, PlayerState | null>();

  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async get(guildId: string): Promise<PlayerState | null> {
    if (this.entries.has(guildId)) {
      const hit = this.entries.get(guildId) ?? null;
      this.remember(guildId, hit);
      return hit;
    }
    const stored = parseJson(PlayerStateSchema, await this.redis.get(RedisKeys.playerState(guildId)));
    this.remember(guildId, stored);
    return stored;
  }

  /**
   * From a `player:state` Guild event. An older revision of the same Bot process is ignored; a new
   * epoch (the Bot restarted, revisions start over) always replaces the cached state (ADR-0007).
   */
  apply(state: PlayerState): boolean {
    const cached = this.entries.get(state.guildId);
    if (cached && cached.epoch === state.epoch && state.revision < cached.revision) return false;
    this.remember(state.guildId, state);
    return true;
  }

  /** From a `player:gone` Guild event. */
  clear(guildId: string): void {
    this.remember(guildId, null);
  }

  /** Events were missed, so any entry may be old: the next read of each Guild goes to Redis. */
  forget(): void {
    this.entries.clear();
  }

  private remember(guildId: string, state: PlayerState | null): void {
    this.entries.delete(guildId);
    this.entries.set(guildId, state);
    if (this.entries.size > CAPACITY) {
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
  }
}
