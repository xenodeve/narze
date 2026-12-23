import { LavalinkManager, Player } from "lavalink-client";

export interface LavalinkConfig {
  host: string;
  port: number;
  password: string;
  sendToShard: (guildId: string, payload: unknown) => void;
  client: { id: string; username: string };
  /** Between two tries to reach a node that is away; lavalink-client's default is 10 s. */
  retryDelayMs?: number;
}

/** A Player whose node may be away: lavalink-client leaves both failures below to nobody (#209). */
class BotPlayer extends Player {
  /** Without its node the library removes the Player but never says so, and the Dashboard keeps showing it. */
  override async destroy(...args: Parameters<Player["destroy"]>) {
    try {
      return await super.destroy(...args);
    } catch (error) {
      if (this.LavalinkManager.getPlayer(this.guildId) === this) throw error;
      this.LavalinkManager.emit("playerDestroy", this, args[0]);
      return this;
    }
  }

  /** `noReplace` is the library's own call for the next song, which it does not await: a rejection exits Bun. */
  override async play(options: Parameters<Player["play"]>[0] = {}) {
    const playing = super.play(options);
    if (!options.noReplace) return playing;
    return playing.catch((error: Error) => {
      console.warn(`[bot] next song in ${this.guildId}: ${error.message}`);
    });
  }
}

/** The Bot's one Lavalink manager. Every node option the Bot relies on is set here and nowhere else. */
export function createLavalink(config: LavalinkConfig): LavalinkManager {
  const manager = new LavalinkManager({
    nodes: [
      {
        id: "main",
        host: config.host,
        port: config.port,
        authorization: config.password,
        // Bun's WebSocket rejects the close code lavalink-client uses on error (ADR-0004).
        closeOnError: false,
        // The one node there is: by default it is given up, and forgotten, after 5 tries (#209).
        retryAmount: Number.POSITIVE_INFINITY,
        ...(config.retryDelayMs === undefined ? {} : { retryDelay: config.retryDelayMs }),
      },
    ],
    playerClass: BotPlayer,
    sendToShard: config.sendToShard,
    client: config.client,
  });
  // The library's socket handler rejects, to nobody, when the node dies between accepting the socket
  // and answering /v4/info. The socket's close follows and starts the next try.
  for (const node of manager.nodeManager.nodes.values()) {
    const socket = node as unknown as { open(): Promise<void> };
    const open = socket.open.bind(node);
    socket.open = () => open().catch((error: Error) => void manager.nodeManager.emit("error", node, error));
  }
  return manager;
}
