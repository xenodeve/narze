import { LavalinkManager, Player } from "lavalink-client";

export interface LavalinkConfig {
  host: string;
  port: number;
  password: string;
  sendToShard: (guildId: string, payload: unknown) => void;
  client: { id: string; username: string };
  /** Between two tries to reach a node that is away; lavalink-client's default is 10 s. */
  retryDelayMs?: number;
  /** How long Discord may take to answer a request to join or leave voice. */
  voiceAnswerMs?: number;
}

/**
 * Discord does not answer a request that changes nothing, or a join it refuses: after this it is no longer
 * awaited. An answer that takes longer still, as when the gateway reconnects, counts as a kick.
 */
const VOICE_ANSWER_MS = 10_000;

/** Between two tries to read the info of a node that is connected. */
const INFO_RETRY_MS = 2000;

/** Players on their way out: the manager has forgotten them, and `playerDestroy` waits for the node's answer. */
const leaving = new Set<Player>();
export const isLeaving = (manager: LavalinkManager, guildId: string): boolean =>
  [...leaving].some((player) => player.guildId === guildId && player.LavalinkManager === manager);

/** A Player whose node may be away: lavalink-client leaves both failures below to nobody (#209). */
class BotPlayer extends Player {
  /** Without its node the library removes the Player but never says so, and the Dashboard keeps showing it. */
  override async destroy(...args: Parameters<Player["destroy"]>) {
    // One that its node took down is what Queue Recovery brings back.
    const first = !leaving.has(this) && !String(args[0] ?? "").startsWith("Node");
    if (first) leaving.add(this);
    try {
      return await super.destroy(...args);
    } catch (error) {
      if (this.LavalinkManager.getPlayer(this.guildId) === this) throw error;
      this.LavalinkManager.emit("playerDestroy", this, args[0]);
      return this;
    } finally {
      if (first) leaving.delete(this);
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
  /** Per Guild, the voice channels the Bot asked for (null: to leave) that Discord has not answered yet. */
  const asked = new Map<string, Array<{ channelId: string | null; at: number }>>();
  const awaited = (guildId: string) => {
    const since = Date.now() - (config.voiceAnswerMs ?? VOICE_ANSWER_MS);
    return (asked.get(guildId) ?? []).filter(({ at }) => at > since);
  };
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
    sendToShard: (guildId, payload) => {
      asked.set(guildId, [...awaited(guildId), { channelId: payload.d.channel_id, at: Date.now() }]);
      config.sendToShard(guildId, payload);
    },
    client: config.client,
  });
  // The answer to a leave can come when the next Player of the Guild is there already, and the library would
  // take it for that one being kicked (#213). Discord answers in order, so what was asked before is over too.
  const sendRawData = manager.sendRawData.bind(manager);
  manager.sendRawData = async (packet) => {
    if ("t" in packet && packet.t === "VOICE_STATE_UPDATE" && "d" in packet) {
      const { guild_id, user_id, channel_id } = packet.d as { guild_id: string; user_id: string; channel_id?: string };
      const open = awaited(guild_id);
      // Not config.client: init() brings the real id when DISCORD_CLIENT_ID is not set.
      const own = user_id === manager.options.client?.id;
      const answered = own ? open.findIndex(({ channelId }) => channelId === (channel_id ?? null)) : -1;
      if (answered >= 0) {
        asked.set(guild_id, open.slice(answered + 1));
        if (!channel_id) return;
      }
    }
    return sendRawData(packet);
  };
  // The library's socket handler rejects, to nobody, when the node dies between accepting the socket
  // and answering /v4/info. The socket's close follows and starts the next try.
  for (const node of manager.nodeManager.nodes.values()) {
    const socket = node as unknown as { open(): Promise<void> };
    const open = socket.open.bind(node);
    const report = (error: Error) => void manager.nodeManager.emit("error", node, error);
    socket.open = () => open().catch(report);
    // The library asks once. A failure while the socket stays open would leave a node that plays but counts as
    // away until the Bot restarts (#209), and one answered in JSON would pass for the info itself.
    const fetchInfo = node.fetchInfo.bind(node);
    node.fetchInfo = async () => {
      for (let tries = 0; ; tries++) {
        try {
          const info = await fetchInfo();
          if (info.sourceManagers) return info;
          throw new Error(`/v4/info: ${(info as { message?: string }).message}`);
        } catch (error) {
          if (!node.connected) throw error;
          if (tries === 0) report(error as Error);
          await Bun.sleep(config.retryDelayMs ?? INFO_RETRY_MS);
        }
      }
    };
  }
  return manager;
}
