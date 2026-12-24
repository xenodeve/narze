import type { EventEmitter } from "node:events";
import type { LavalinkManager, LavalinkNode } from "lavalink-client";
import type { Music } from "./music/music";

/** Spec #21: Queue Recovery waits this long after the Lavalink node is up, as v5 did. */
const RECOVERY_DELAY_MS = 5_000;

export interface LavalinkWatchOptions {
  lavalink: LavalinkManager;
  /** The Discord client: its raw packets carry the voice connection lavalink-client needs. */
  discord: Pick<EventEmitter, "on">;
  music: Pick<Music, "recover" | "nodeLost" | "nodeBack">;
  /** Whether a snapshot's Guild and voice channel still exist; one that does not is dropped. */
  stillThere: (snapshot: { guildId: string; voiceChannelId: string }) => boolean;
  recoveryDelayMs?: number;
  log?: Pick<Console, "log" | "warn">;
}

/** What the Bot does when its Lavalink node comes and goes. main.ts and the tests share this wiring. */
export function watchLavalink({
  lavalink,
  discord,
  music,
  stillThere,
  recoveryDelayMs = RECOVERY_DELAY_MS,
  log = console,
}: LavalinkWatchOptions) {
  let started = false;
  /** An absence is logged once, not at every try. */
  let away = false;
  // Connected is not enough: until /v4/info is read, lavalink-client refuses every search.
  const ready = () => lavalink.nodeManager.leastUsedNodes().some((node) => node.info && node.sessionId);

  function scheduleRecovery(): void {
    setTimeout(() => {
      music
        .recover(stillThere)
        .then((count) => count > 0 && log.log(`[bot] Queue Recovery restored ${count} Player(s)`))
        .catch((error: Error) => log.warn(`[bot] Queue Recovery: ${error.message}`));
    }, recoveryDelayMs);
  }

  function gone(node: LavalinkNode, reason: string): void {
    if (away) return;
    away = true;
    log.warn(`[bot] lavalink node ${node.id} is away (${reason}); trying until it is back`);
  }

  discord.on("raw", (packet) => {
    // A voice packet cannot reach a node that is away; the Player keeps it for when the node is back.
    lavalink.sendRawData(packet).catch((error: Error) => ready() && log.warn(`[bot] voice packet: ${error.message}`));
  });
  lavalink.nodeManager.on("error", (node, error) => {
    if (node.connected) log.warn(`[bot] lavalink node ${node.id}: ${error.message}`);
    else gone(node, error.message);
  });
  lavalink.nodeManager.on("disconnect", (node, { code, reason }) => {
    gone(node, reason || `code ${code}`);
    music.nodeLost();
  });
  lavalink.nodeManager.on("connect", (node) => {
    away = false;
    log.log(`[bot] lavalink node ${node.id} connected`);
    if (started) scheduleRecovery();
  });
  // Not "connect": that can come before this message, which brings the session the Players need. The
  // library reads it right after this event.
  lavalink.nodeManager.on("raw", (_node, payload) => {
    if ((payload as { op?: string }).op === "ready") queueMicrotask(() => void music.nodeBack());
  });

  return {
    /** A node to play on is connected: the gate of every way to give the Bot a command. */
    ready,
    /** Discord is ready and old Player States are swept: Queue Recovery may run from now on. */
    start(): void {
      started = true;
      if (ready()) scheduleRecovery();
    },
  };
}
