/**
 * The Bot for the Dashboard's full-chain.spec.ts (#209): the engine, publisher, command bus and guild
 * registry of main.ts on a Lavalink node and Redis, with the one part a test cannot have, Discord's gateway,
 * played by an emitter. Started as `bun test/e2e-bot.ts <guildId> <ownerId> <memberId> <voiceChannelId>`;
 * prints `ready <Lavalink session id>` once it takes commands. It would pass for a real Bot, so it takes a Redis
 * and a Lavalink on this machine only, and commands for its own Guild only.
 */
import { EventEmitter } from "node:events";
import { DEFAULT_REDIS_URL, lavalinkNode, PlayerCommandSchema, parseJson } from "@narze/shared";
import Redis from "ioredis";
import { startCommandBus } from "../src/command-bus";
import { createGuildRegistry } from "../src/guild-registry";
import { startHeartbeat } from "../src/heartbeat";
import { createLavalink } from "../src/lavalink";
import { watchLavalink } from "../src/lavalink-watch";
import { createMusic } from "../src/music/music";
import { createPlayerPublisher } from "../src/music/player-state";

const [guildId, ownerId, memberId, voiceChannelId] = process.argv.slice(2);
if (!guildId || !ownerId || !memberId || !voiceChannelId) throw new Error("give the four ids");
const redisUrl = process.env.REDIS_URL ?? DEFAULT_REDIS_URL;
const node = lavalinkNode(process.env);
for (const host of [new URL(redisUrl).hostname, node.host])
  if (!["127.0.0.1", "localhost", "[::1]"].includes(host))
    throw new Error("only for a Redis and a Lavalink on this machine");
const BOT = { id: "1100000000000000078", username: "narze-e2e" };
const redis = new Redis(redisUrl);

const discord = new EventEmitter();
const lavalink = createLavalink({
  ...node,
  client: BOT,
  // Discord answers a join with the voice connection Lavalink needs.
  sendToShard: (guild_id, payload) => {
    const { channel_id } = (payload as { d: { channel_id: string | null } }).d;
    const state = { guild_id, user_id: BOT.id, session_id: "voice", channel_id };
    discord.emit("raw", { t: "VOICE_STATE_UPDATE", d: state });
    if (channel_id) discord.emit("raw", { t: "VOICE_SERVER_UPDATE", d: { guild_id, token: "t", endpoint: "e" } });
  },
});
const music = createMusic({ lavalink, publisher: createPlayerPublisher(redis), announce: async () => {} });
const { ready } = watchLavalink({ lavalink, discord, music, stillThere: () => true });

const registry = createGuildRegistry(redis);
await registry.add({ id: guildId, memberCount: 2, ownerId, voice: [[memberId, voiceChannelId]] });
await registry.voiceChannels(guildId, [
  { id: voiceChannelId, name: "Lounge", members: [], visibleToEveryMember: true },
]);
// Pub/sub is not per database: a dev Backend on this Redis talks on the same channel.
const subscriber = redis.duplicate();
const emit = subscriber.emit.bind(subscriber);
subscriber.emit = (event: string, ...args: unknown[]) =>
  event === "message" && parseJson(PlayerCommandSchema, args[1] as string)?.guildId !== guildId
    ? false
    : emit(event, ...args);
await startCommandBus({ subscriber, redis, music, ready, textChannelFor: () => null });
await lavalink.init(BOT);
while (!ready()) await Bun.sleep(20);
startHeartbeat({
  publish: (channel, message) => redis.publish(channel, message),
  botId: () => BOT.id,
  mode: "connected",
  version: "e2e",
  guildCount: () => 1,
});
console.log(`ready ${lavalink.nodeManager.leastUsedNodes()[0]?.sessionId}`);
