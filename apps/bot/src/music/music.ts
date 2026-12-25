import type { Requester, Track } from "@narze/shared";
import { GuildEventTypes, moveTrack, type VoiceEventType } from "@narze/shared";
import { createTtlCache } from "@narze/shared/ttl-cache";
import type { LavalinkManager, Track as LavalinkTrack, Player, RepeatMode } from "lavalink-client";
import { isLeaving } from "../lavalink";
import { type AnnounceFlags, NO_FLAGS, nowPlayingNotice, recoveryNotice, shouldAnnounce } from "./announce";
import type { Artwork } from "./artwork";
import { type Choice, createSuggester } from "./autocomplete";
import type { Notice } from "./format";
import { type PlayerPublisher, toPlayerState } from "./player-state";
import { playlistDisplayName, resolveQuery, SPOTIFY_COLLECTION } from "./query";
import type { QueueSnapshot, SnapshotStore, StoredTrack } from "./queue-snapshot";
import { type SongFacts, sameSong } from "./same-song";
import { toTrack } from "./track";

/** Spec #6/#19: a new Player starts at volume 15. */
export const DEFAULT_VOLUME = 15;
/** Spec #26: a queued track resolved longer ago than this is resolved again before it plays. */
export const STALE_AFTER_MS = 4 * 60 * 60 * 1000;

export interface PlayRequest {
  guildId: string;
  voiceChannelId: string;
  textChannelId: string;
  query: string;
  requester: Requester;
  /** Play next: insert at the head of the queue instead of the end (#101). */
  next?: boolean;
  /** /playat: 0-based index in the upcoming queue (#102). */
  position?: number;
  /** Play Now (/skipplay #102, the Dashboard #191): cuts the current track and keeps the queue. */
  skipplay?: boolean;
  /**
   * Operator console (#112, spec #119): this Player posts nothing to Discord for the rest of its
   * session, whoever queues next. Ends when the Player is gone.
   */
  silent?: boolean;
}

/** A playlist added by one play request (spec #4): what the reply shows. */
export interface AddedPlaylist {
  name: string;
  url: string;
  count: number;
  durationMs: number;
  thumbnail: string | null;
  /** The playlist display icon (spec #67 `playlist_display`). */
  icon?: string;
}

/** How long a reply or notice waits for a lookup before it goes out with the fallback. */
const ICON_WAIT_MS = 1500;
/** Resolves with the promise, or rejects once `ms` have passed. */
const within = <T>(ms: number, promise: Promise<T>): Promise<T> =>
  Promise.race([promise, new Promise<T>((_, reject) => setTimeout(() => reject(new Error("timeout")), ms))]);

export type PlayResult =
  /** `undo`: the id that undoes it, after a play that cut a song (#191) or went into the queue (#207). */
  | { kind: "started"; track: Track; undo?: string }
  | { kind: "queued"; track: Track; position: number; undo: string }
  | { kind: "playlist"; playlist: AddedPlaylist; started: boolean; firstPosition: number; undo?: string }
  | { kind: "error"; reason: "empty" | "unsupported" | "coming-soon" | "not-found" | "failed" };

export interface MusicOptions {
  lavalink: LavalinkManager;
  /** Identifies this Bot process in every Player State (ADR-0007); a restart picks a new one. */
  epoch?: string;
  /** Title of a Spotify URL from its public oEmbed, for links Lavalink cannot resolve (spec #70). */
  oembedTitle?: (url: string) => Promise<string | null>;
  /** The song a Spotify track link names, from the Web API (#220); null without credentials. */
  spotifyTrack?: (url: string) => Promise<SongFacts | null>;
  publisher: Pick<PlayerPublisher, "publish" | "gone" | "jump" | "voice">;
  /** Posts a notice in a text channel; `false` when that channel cannot take it. */
  announce: (channelId: string, notice: Notice) => Promise<boolean | void>;
  now?: () => number;
  /** Queue Snapshots for Queue Recovery (#103); without it nothing is written or restored. */
  snapshots?: SnapshotStore;
  /** Pictures and the author icon (spec #62–#67); without it Lavalink's artwork and the avatar are used. */
  artwork?: Pick<Artwork, "trackArt" | "playlistArt" | "icon">;
  /** Spec #68 `use_playlist_url`: a playlist track's notice links to the playlist, not the track. */
  usePlaylistUrl?: boolean;
  /** Spec #12: the Guild's Music Channel, where notices go instead of the command's channel. */
  noticeChannel?: (guildId: string) => string | null;
  /** Spec #28: wait before reconnecting after a voice drop, then before seeking back. */
  voiceRetryMs?: [number, number];
  /** #108: Listening Sessions and Play History hear every track start and the Player leaving. */
  history?: {
    /** `recovered`: Queue Recovery or an undone play now restarted this track; it is not a new play. */
    trackStarted(guildId: string, track: Track, voiceChannelId: string | null, recovered: boolean): void;
    playerGone(guildId: string): void;
  };
}

/** Spec #28: Discord voice close codes worth reconnecting on (plus any close from Discord's side). */
const RECOVERABLE_VOICE_CODES = new Set([4006, 4009, 4014, 4015]);

// Per-player data keys (lavalink-client player.set/get).
const CYCLE: Record<RepeatMode, RepeatMode> = { off: "track", track: "queue", queue: "off" };
const FLAGS = "narze.flags";
const REVISION = "narze.revision";
const TEXT_CHANNEL = "narze.textChannelId";
const ADDED_AT = "addedAt";
/** Track userData: the play that added it, which `undo` takes back (#207). */
const ADDED_BY = "addedBy";
/** Track userData: the playlist a track was added from (spec #66). */
const PLAYLIST = "playlist";
/** Track userData: the resolved picture (spec #62/#63), null when none checked out. */
const ARTWORK = "artworkUrl";
const LAST_SEEK = "narze.lastSeekAt";
/** While a dropped voice connection comes back: the current play, and where it goes on. A seek moves that (#216). */
const DROPPED = "narze.dropped";
type Dropped = { song: LavalinkTrack; positionMs: number };
/** When the current play began (#212). A song that goes on, after a cut or a restart, keeps it. */
const STARTED_AT = "narze.startedAt";
/** 24/7 (spec #10, #27): the Player stays in voice as an Idle Player when the queue ends. */
const TWENTY_FOUR_SEVEN = "narze.twentyFourSeven";
/** Operator console (#112): this Player posts nothing to Discord for its whole session. */
const SILENT = "narze.silent";
/** Queue Recovery is restoring this Player; the track start that follows clears it. */
const RECOVERING = "narze.recovering";
/** Where the song was when the Lavalink node went away (#209); set until it plays again. */
const LOST_AT = "narze.lostAt";
/** The longest a command waits for a lost song to be back: Discord takes no answer after 3 s (#213). */
const BROUGHT_BACK_MS = 1_500;
/**
 * The longest a command waits for the Dashboard to be told. Redis gets it anyway: ioredis keeps what was under
 * way when Redis went until it is back, and nothing may wait for that (#211).
 */
const TELL_MS = 1_000;
/** The song whose start was reported and whose end was not: the only one that can go on after an outage. */
const STARTED = "narze.started";
/** The next track start is a paused song coming back: lavalink-client counts every start as playing. */
const START_PAUSED = "narze.startPaused";
/** The song the last play now cut (#191). It goes with the Player: never in the Queue Snapshot. */
const CUT = "narze.cut";
/** The cut song an undo is bringing back; its track start clears it. */
const RESUMED = "narze.resumed";

/** What one play now replaced, and what it left behind. */
interface Cut {
  id: string;
  track: LavalinkTrack;
  positionMs: number;
  /** The song that cut it. */
  by: LavalinkTrack;
  /** The upcoming queue once `by` plays: an undo needs it unchanged. */
  left: LavalinkTrack[];
  /** `by` could not be loaded: the queue moved on by itself, nobody changed it. */
  failed?: boolean;
}

/**
 * Publishing is best-effort: playback must go on when Redis is down (ADR-0003), and lavalink-client
 * does not await its event handlers, where a rejection would exit Bun.
 */
const warn = (what: string) => (error: unknown) =>
  console.warn(`[bot] ${what}: ${error instanceof Error ? error.message : String(error)}`);

type LoadError = { message?: string; causeStackTrace?: string };
/** A failed load is tried again only when it failed this fast (#220). */
const RETRY_WITHIN_MS = 1500;

/** Why a load answered no tracks. Lavalink words every failure of a source the same; the reason is in its trace. */
function whyNothing(result: object): string {
  const { loadType, exception } = result as { loadType?: string; exception?: LoadError | null };
  if (!exception) return loadType ? "nothing found" : "the node did not answer the load";
  const causes = [...(exception.causeStackTrace ?? "").matchAll(/^Caused by: (?:[\w.$]+: )?(.+)$/gm)];
  return [exception.message, causes.at(-1)?.[1]].filter(Boolean).join(": ").replace(/\s+/g, " ");
}

/** A dying node refuses requests a moment before its socket closes: wait this long to tell why one failed. */
const NODE_GONE_MS = 1000;

/** Lavalink sends a playing song's position this often (infra/lavalink/application.yml). */
const PLAYER_UPDATE_MS = 5000;

/** The node read the request and will not play this song: asking again changes nothing. */
class Refused extends Error {}

const isLost = (player: Player) => player.get<number | undefined>(LOST_AT) !== undefined;
const isSilent = (player: Player) => player.get<boolean | undefined>(SILENT) === true;
const flagsOf = (player: Player): AnnounceFlags => player.get<AnnounceFlags | undefined>(FLAGS) ?? NO_FLAGS;
/** lavalink-client's `position` keeps counting from its last update while the Player is paused. */
const positionOf = (player: Player) => (player.paused ? player.lastPosition : player.position);
const dataOf = (track: LavalinkTrack, key: string): unknown =>
  (track.userData as Record<string, unknown> | undefined)?.[key];
const addedAtOf = (track: LavalinkTrack) => dataOf(track, ADDED_AT) as number | undefined;
/** Where the song was last heard: a node that dies without a word is noticed up to a minute later. */
function lastHeardAt(player: Player): number {
  if (player.paused || player.lastPositionChange === null) return player.lastPosition;
  const since = Math.min(Date.now() - player.lastPositionChange, PLAYER_UPDATE_MS);
  return Math.min(player.lastPosition + since, player.queue.current?.info.duration || Number.POSITIVE_INFINITY);
}

/**
 * The Bot's music engine over lavalink-client: commands call it, and every change it makes is
 * published as a Player State (ADR-0002) and, on track start, maybe announced (spec #23–#25).
 */
/** v5: GET https://open.spotify.com/oembed?url=<url>, title with " - " replaced by a space (spec #70). */
async function spotifyOembedTitle(url: string): Promise<string | null> {
  const res = await fetch(`https://open.spotify.com/oembed?url=${encodeURIComponent(url)}`, {
    signal: AbortSignal.timeout(5000),
  }).catch(() => null);
  if (!res?.ok) return null;
  const body = (await res.json().catch(() => null)) as { title?: unknown } | null;
  return typeof body?.title === "string" ? body.title : null;
}

/** The outcome of a queue edit that names its track (#102). */
export type QueueEdit = "ok" | "invalid-index" | "stale";
/** The outcome of an undo (#191, #207): used, replaced or never there, or the queue moved on. */
export type UndoResult = "ok" | "undo-gone" | "undo-changed";

export function createMusic({
  lavalink,
  publisher,
  announce,
  epoch = crypto.randomUUID(),
  oembedTitle = spotifyOembedTitle,
  spotifyTrack = async () => null,
  now = Date.now,
  snapshots,
  voiceRetryMs = [1000, 500],
  artwork,
  usePlaylistUrl = false,
  noticeChannel = () => null,
  history,
}: MusicOptions) {
  /**
   * Spec #12: a notice goes to the Guild's Music Channel; when that channel cannot take it (deleted,
   * or the Bot lost Send Messages) it falls back to the channel the command came from.
   */
  async function notify(guildId: string, fallback: string | null, notice: Notice): Promise<void> {
    const music = noticeChannel(guildId);
    if (music && (await announce(music, notice)) !== false) return;
    if (fallback && fallback !== music) await announce(fallback, notice);
  }

  /** Lookups in flight: the notice at track start waits on the one artLater began (#178). */
  const resolving = new WeakMap<LavalinkTrack, Promise<void>>();

  /** Resolves a track's picture once (spec #62/#63); toTrack reads it from userData. */
  function resolveArt(track: LavalinkTrack): Promise<void> {
    const data = (track.userData ?? {}) as Record<string, unknown>;
    if (!artwork || ARTWORK in data) return Promise.resolve();
    const pending = resolving.get(track);
    if (pending) return pending;
    const lookup = artwork
      .trackArt(track)
      .catch(() => track.info.artworkUrl ?? null)
      .then((url) => {
        track.userData = { ...(track.userData as Record<string, unknown>), [ARTWORK]: url };
      })
      .finally(() => resolving.delete(track));
    resolving.set(track, lookup);
    return lookup;
  }

  /**
   * Resolves a track's picture without holding anything up: the Dashboard and the notice go out
   * with Lavalink's picture, and the resolved one follows as its own revision while the Player still
   * has the track.
   */
  function artLater(player: Player, track: LavalinkTrack): void {
    if (!artwork || ARTWORK in ((track.userData ?? {}) as Record<string, unknown>)) return;
    void resolveArt(track).then(async () => {
      const held = player.queue.current === track || (player.queue.tracks as LavalinkTrack[]).includes(track);
      if (held && lavalink.getPlayer(player.guildId) === player) await commit(player);
    }, warn("resolve artwork"));
  }

  const sourceManagers = () => lavalink.nodeManager.leastUsedNodes()[0]?.info?.sourceManagers ?? [];

  // Spec #69: autocomplete answers are kept 30 minutes, at most 1000 of them, in this process
  // (it works without Redis, ADR-0003).
  const suggestions = createTtlCache<string, Choice[]>({ ttlMs: 30 * 60_000, max: 1000, now });
  const suggester = createSuggester({
    cache: suggestions,
    sources: sourceManagers,
    load: async (query, source) => {
      const node = lavalink.nodeManager.leastUsedNodes()[0];
      if (!node) throw new Error("no Lavalink node");
      // Discord drops an autocomplete answer after 3 s.
      const found = await within(2500, node.search(source ? { query, source } : { query }, { id: "autocomplete" }));
      return {
        loadType: found.loadType,
        tracks: found.tracks,
        playlistName: (found as { playlist?: { name?: string } | null }).playlist?.name,
      };
    },
  });

  const is247 = (player: Player) => player.get<boolean | undefined>(TWENTY_FOUR_SEVEN) === true;

  /** Every queue mutation bumps the Queue Revision (ADR-0007). */
  const bump = (player: Player) => player.set(REVISION, (player.get<number | undefined>(REVISION) ?? 0) + 1);

  /** A queue edit lands: one new revision, then the state goes out. */
  async function commit(player: Player): Promise<void> {
    bump(player);
    await publish(player);
  }

  /** Tells the Dashboard: best effort, and never for longer than a command can wait. */
  const tell = (what: string, sent: Promise<unknown>): Promise<unknown> =>
    Promise.race([sent.catch(warn(what)), Bun.sleep(TELL_MS)]);

  async function publish(player: Player): Promise<void> {
    // A destroyed player (/leave while a track start was being handled) must not come back.
    if (lavalink.getPlayer(player.guildId) !== player) return;
    const state = toPlayerState(
      {
        guildId: player.guildId,
        current: player.queue.current,
        queue: player.queue.tracks as LavalinkTrack[],
        position: positionOf(player),
        // Without its node the song stands still, so no client may count on.
        paused: player.paused || isLost(player),
        volume: player.volume,
        repeatMode: player.repeatMode,
        voiceChannelId: player.voiceChannelId,
      },
      {
        revision: player.get<number | undefined>(REVISION) ?? 0,
        twentyFourSeven: is247(player),
        now: now(),
        epoch,
        lastSeekAt: player.get<number | undefined>(LAST_SEEK) ?? null,
        startedAt: player.get<number | undefined>(STARTED_AT),
        recovering: player.get<boolean | undefined>(RECOVERING) === true || isLost(player),
      },
    );
    // Every published change is also what a restart would need (Queue Snapshot, #103). The write
    // is ordered per Guild by the store; the Dashboard does not wait for the disk.
    void save(player);
    // An Invalid Player State is never published.
    if (state) await tell("publish Player State", publisher.publish(state));
  }

  const toStoredTrack = (track: LavalinkTrack): StoredTrack | null =>
    track.encoded
      ? {
          encoded: track.encoded,
          info: { ...track.info },
          userData: track.userData as Record<string, unknown> | undefined,
          requester: track.requester,
        }
      : null;

  const fromStoredTrack = (track: StoredTrack) =>
    lavalink.utils.buildTrack(
      { encoded: track.encoded, info: track.info, pluginInfo: {}, userData: track.userData ?? {} } as never,
      track.requester,
    ) as LavalinkTrack;

  /** Writes this Player's Queue Snapshot; best-effort, like publishing. */
  async function save(player: Player): Promise<void> {
    if (!snapshots || !player.voiceChannelId) return;
    const lostAt = player.get<number | undefined>(LOST_AT);
    const song = player.queue.current;
    // A song still to be brought back stays at its place. One that never started goes on waiting in the Queue.
    const begun = [STARTED, RESUMED].some((key) => player.get<LavalinkTrack | undefined>(key) === song);
    const waiting = lostAt !== undefined && !begun;
    const current = song && !waiting ? toStoredTrack(song) : null;
    const queue = (waiting && song ? [song, ...player.queue.tracks] : player.queue.tracks) as LavalinkTrack[];
    const snapshot: QueueSnapshot = {
      guildId: player.guildId,
      voiceChannelId: player.voiceChannelId,
      textChannelId: player.get<string | undefined>(TEXT_CHANNEL) ?? player.textChannelId ?? null,
      current,
      positionMs: current ? Math.max(0, Math.round(lostAt ?? positionOf(player))) : 0,
      paused: player.paused,
      queue: queue.map(toStoredTrack).filter((t): t is StoredTrack => t !== null),
      volume: player.volume,
      repeatMode: player.repeatMode,
      twentyFourSeven: is247(player),
      silent: isSilent(player),
      savedAt: now(),
    };
    await snapshots.save(snapshot).catch(warn("save Queue Snapshot"));
  }

  /**
   * Queue Recovery of one Guild: a Player with everything its snapshot has, which then comes back like one whose
   * node went away. So a node that fails or leaves meanwhile costs nothing (#211). Whether it is back.
   */
  async function restore(snapshot: QueueSnapshot): Promise<boolean> {
    // A snapshot without a current track but with a queue plays the queue's head from the start.
    const [head, ...rest] = snapshot.current ? [snapshot.current, ...snapshot.queue] : snapshot.queue;
    const current = head ? fromStoredTrack(head) : null;
    // Read before there is a Player: one that cannot be read leaves nothing half built.
    const upcoming = rest.map(fromStoredTrack);
    const positionMs = snapshot.current ? snapshot.positionMs : 0;
    const player = playerFor(snapshot, snapshot.volume);
    player.set(LOST_AT, positionMs);
    player.set(TWENTY_FOUR_SEVEN, snapshot.twentyFourSeven);
    if (snapshot.silent) player.set(SILENT, true);
    if (current) {
      player.queue.current = current;
      player.lastPosition = positionMs;
      player.paused = snapshot.paused;
      // The Dashboard shows "recovering" until the track starts; the notice below replaces Now Playing.
      player.set(RECOVERING, true);
      // It was playing; a song that only waited in the Queue starts for the first time.
      if (snapshot.current) player.set(STARTED, current);
      player.set(FLAGS, { ...NO_FLAGS, dontShow: true });
    }
    await player.setRepeatMode(snapshot.repeatMode);
    if (upcoming.length > 0) await player.queue.add(upcoming);
    if (!snapshot.silent) {
      const notice = recoveryNotice(current ? toTrack(current) : null, positionMs, rest.length);
      void notify(snapshot.guildId, snapshot.textChannelId, notice).catch(warn("recovery notice"));
    }
    await commit(player);
    await bringBack(player);
    return lavalink.getPlayer(snapshot.guildId) === player && !isLost(player);
  }

  /** lavalink-client hands a node's refusal back like an answer, and only a Player's answer names its Guild. */
  function accepted(player: Player, answer: unknown): void {
    const { guildId, message, status } = (answer ?? {}) as { guildId?: string; message?: string; status?: number };
    if (guildId === player.guildId) return;
    throw new (status === 400 ? Refused : Error)(message ?? "refused by Lavalink");
  }

  /** Plays a song that goes on where it was, paused if it was. */
  async function playFrom(
    player: Player,
    options: { clientTrack: LavalinkTrack; position: number; paused: boolean; voice?: Player["voice"] },
  ): Promise<void> {
    player.set(START_PAUSED, options.paused);
    accepted(player, await player.play(options as Parameters<Player["play"]>[0]));
  }

  /** The session of the connected node; undefined while it is away. A node that returns has a new one. */
  const nodeSession = () => lavalink.nodeManager.leastUsedNodes()[0]?.sessionId ?? undefined;

  /** After a failed request: whether the node of that session is gone, not just unwilling. */
  async function nodeLeft(session: string | undefined): Promise<boolean> {
    await Bun.sleep(NODE_GONE_MS);
    return session === undefined || nodeSession() !== session;
  }

  /**
   * Plays the current song from where it was lost. One that the node refuses is dropped, and the next one
   * plays from its start, as in normal play. False when no song is left, or the Player itself is gone.
   */
  async function playOn(player: Player, voice: Player["voice"] | undefined): Promise<boolean> {
    while (player.queue.current) {
      const song = player.queue.current;
      const position = player.get<number | undefined>(LOST_AT) ?? 0;
      try {
        await playFrom(player, { clientTrack: song, position, paused: player.paused, ...(voice ? { voice } : {}) });
        return true;
      } catch (error) {
        if (!(error instanceof Refused)) throw error;
        if (lavalink.getPlayer(player.guildId) !== player) return false;
        warn(`"${song.info.title}" in ${player.guildId}`)(error);
        player.queue.current = (player.queue.tracks.shift() as LavalinkTrack | undefined) ?? null;
        player.set(LOST_AT, 0);
        player.set(RECOVERING, false);
        player.set(FLAGS, NO_FLAGS);
      }
    }
    // The pause was the refused song's, not the next one's.
    player.set(START_PAUSED, undefined);
    player.paused = false;
    return false;
  }

  /** Puts a Player the node lost on the node that is back: voice, volume, song, place and pause (#209). */
  async function bringBack(player: Player, again = true): Promise<void> {
    const positionMs = player.get<number | undefined>(LOST_AT);
    if (positionMs === undefined || lavalink.getPlayer(player.guildId) !== player) return;
    const session = nodeSession();
    // The voice connection Discord gave is still good. Without one yet, ask: it follows by itself.
    const { token, endpoint, sessionId } = player.voice;
    const voice = token && endpoint && sessionId ? player.voice : undefined;
    const song = player.queue.current;
    const resumed = song !== null && player.get<LavalinkTrack | undefined>(STARTED) === song;
    if (resumed) {
      // The same song going on: no notice, and not a new play.
      player.set(FLAGS, { ...NO_FLAGS, dontShow: true });
      player.set(RECOVERING, true);
    }
    try {
      if (!voice) await player.connect();
      const playing = await playOn(player, voice);
      // Told to leave, or moved, meanwhile: nothing more is said or sent for it.
      if (lavalink.getPlayer(player.guildId) !== player) return;
      if (!playing) {
        if (song && !is247(player)) {
          await player.destroy();
          return;
        }
        if (voice) {
          const playerOptions = { voice, volume: player.lavalinkVolume };
          accepted(player, await player.node.updatePlayer({ guildId: player.guildId, playerOptions }));
        }
      }
      // The answer of a node that has gone away again since must not clear the new mark.
      if (nodeSession() !== session) return;
      player.set(LOST_AT, undefined);
      // Also an Idle Player: what was published of it meanwhile says that it is coming back.
      if (!player.queue.current) await commit(player);
      // Also the end of a voice drop the outage overtook (onVoiceClosed).
      const title = player.queue.current?.info.title ?? null;
      const data = { resumed: resumed && player.queue.current === song, positionMs, title };
      await voiceEvent(player.guildId, GuildEventTypes.voiceReconnected, data);
    } catch (error) {
      if (await nodeLeft(session)) return;
      if (again) return bringBack(player, false);
      warn(`bring back ${player.guildId}`)(error);
      // The node is at fault, not the songs: this reason keeps the Queue Snapshot for its next return.
      await player.destroy("NodeDestroy");
    }
  }

  /**
   * The song of a Spotify track link among YouTube Music's results (#220). When the Web API does not say
   * whose song it is, only exactly the same title counts.
   */
  async function lookFor(player: Player, link: string, requester: Requester): Promise<LavalinkTrack | null> {
    let facts = await spotifyTrack(link);
    if (!facts) {
      const title = await oembedTitle(link);
      facts = title ? { title } : null;
    }
    // Whoever named the song could have named it after an address: that is no search, and is not loaded.
    const text = facts && resolveQuery([facts.title, facts.artists?.[0]].filter(Boolean).join(" "), []);
    if (!facts || !text?.ok || !text.source) return null;
    const found = await player.search({ query: text.query, source: text.source }, requester);
    if (found.tracks.length === 0) warn(`look for ${JSON.stringify(link)}`)(whyNothing(found));
    return sameSong(facts, found.tracks as LavalinkTrack[]);
  }

  async function search(player: Player, query: string, requester: Requester) {
    const resolved = resolveQuery(query, sourceManagers());
    if (!resolved.ok) return { error: resolved.reason } as const;
    const isSpotifyLink = /spotify\.com\//i.test(resolved.query);
    const load = () =>
      player
        .search(
          resolved.source ? { query: resolved.query, source: resolved.source } : { query: resolved.query },
          requester,
        )
        .catch((error: unknown) => {
          // lavalink-client refuses a Spotify link outright when the node has no Spotify source.
          if (isSpotifyLink) return { tracks: [] as unknown[], exception: error as LoadError | null };
          throw error;
        });
    const asked = performance.now();
    let result = await load();
    if (result.tracks.length === 0 && isSpotifyLink) {
      warn(`load ${JSON.stringify(resolved.query)}`)(whyNothing(result));
      // Only an error may pass, and whoever pressed play is waiting: a slow one is not tried again.
      const failed = (result as { loadType?: string }).loadType === "error";
      if (failed && performance.now() - asked < RETRY_WITHIN_MS) result = await load();
    }
    // Spec #70: a Spotify track link the node cannot resolve is looked for on YouTube Music.
    // A playlist's, album's or artist's title would find some song that shares the name.
    if (result.tracks.length === 0 && isSpotifyLink && !SPOTIFY_COLLECTION.test(resolved.query)) {
      const song = await lookFor(player, resolved.query, requester);
      result = { tracks: song ? [song] : [], exception: null };
    }
    const tracks = result.tracks as LavalinkTrack[];
    const listed = (result as { loadType?: string; playlist?: { name?: string } | null }).loadType === "playlist";
    // Spec #65: a YouTube Mix is a radio station.
    const listName = (result as { playlist?: { name?: string } | null }).playlist?.name;
    const name = listName === undefined ? undefined : playlistDisplayName(listName);
    const playlist = listed ? { name: name ?? resolved.query, url: resolved.query } : null;
    const undo = crypto.randomUUID();
    tracks.forEach((track, i) => {
      track.userData = {
        ...track.userData,
        [ADDED_AT]: now(),
        [ADDED_BY]: undo,
        // Spec #66: every playlist track knows where it came from, 1-based.
        ...(playlist ? { [PLAYLIST]: { ...playlist, index: i + 1, total: tracks.length } } : {}),
      };
    });
    return { tracks, playlist, undo } as const;
  }

  function playerFor(
    request: { guildId: string; voiceChannelId: string; textChannelId: string | null },
    volume = DEFAULT_VOLUME,
  ): Player {
    const existing = lavalink.getPlayer(request.guildId);
    if (existing) return existing;
    const player = lavalink.createPlayer({
      guildId: request.guildId,
      voiceChannelId: request.voiceChannelId,
      textChannelId: request.textChannelId ?? undefined,
      selfDeaf: true,
      selfMute: false,
      volume,
    });
    if (request.textChannelId) player.set(TEXT_CHANNEL, request.textChannelId);
    return player;
  }

  async function onTrackStart(player: Player, track: LavalinkTrack | null): Promise<void> {
    if (!track) return;
    // The song that played before, not the next one when that could not be loaded again (#212).
    const recovered =
      player.get<boolean | undefined>(RECOVERING) === true && player.get<LavalinkTrack | undefined>(STARTED) === track;
    player.set(STARTED, track);
    // The cut song goes on where it was (#191): no fresh copy from the start, and not a new play.
    const resumed = player.get<LavalinkTrack | undefined>(RESUMED) === track;
    player.set(RESUMED, undefined);
    player.set(RECOVERING, false);
    player.set(LOST_AT, undefined);
    // It begins without a voice connection: once that is back, this play goes on from here (#216).
    const from = resumed || recovered ? positionOf(player) : 0;
    player.set(DROPPED, reconnecting.has(player.guildId) ? { song: track, positionMs: from } : undefined);
    if (player.get<boolean | undefined>(START_PAUSED)) {
      player.paused = true;
      player.playing = false;
      player.lastPositionChange = null;
    }
    player.set(START_PAUSED, undefined);
    const addedAt = addedAtOf(track);
    // Spec #26 — swap a stale track as soon as it starts (v5 only fixed the metadata and kept
    // playing the stale one). The first moment of the old stream can still be heard.
    if (!resumed && !recovered && addedAt !== undefined && now() - addedAt > STALE_AFTER_MS && track.info.uri) {
      const fresh = await player.search({ query: track.info.uri }, track.requester);
      const replacement = fresh.tracks[0] as LavalinkTrack | undefined;
      if (replacement) {
        replacement.userData = { ...track.userData, [ADDED_AT]: now() };
        await playFrom(player, { clientTrack: replacement, position: 0, paused: player.paused });
        return;
      }
    }
    bump(player);
    const flags = { ...flagsOf(player), trackLoop: player.repeatMode === "track" };
    // Spec #25: the per-track flags last one track.
    player.set(FLAGS, NO_FLAGS);
    player.set(LAST_SEEK, undefined);
    if (!resumed && !recovered) player.set(STARTED_AT, now());
    // Decide on the queue as it was when the track started, before any await: a /play arriving
    // while the picture resolves or the state publishes must not count.
    const announceAllowed = shouldAnnounce(flags, player.queue.tracks.length);
    artLater(player, track);
    const shown = toTrack(track);
    const announceIt = shown !== null && announceAllowed && !isSilent(player);
    // The Dashboard first; the Discord notice is a slower round trip.
    await publish(player);
    if (shown) history?.trackStarted(player.guildId, shown, player.voiceChannelId ?? null, recovered || resumed);
    if (shown && announceIt) {
      const channel = player.get<string | undefined>(TEXT_CHANNEL) ?? player.textChannelId ?? null;
      {
        const from = (track.userData as { playlist?: { url?: string; thumbnail?: string | null } } | undefined)
          ?.playlist;
        // The icon may wait a moment for Spotify and the picture for its largest size (#178), both
        // at once and never longer than ICON_WAIT_MS; past that the avatar and Lavalink's picture go.
        const [iconUrl] = await Promise.all([
          artwork
            ? within(ICON_WAIT_MS, artwork.icon(shown, from?.thumbnail ?? null)).catch(() => undefined)
            : undefined,
          within(ICON_WAIT_MS, resolveArt(track)).catch(() => undefined),
        ]);
        const authorUrl = usePlaylistUrl && from?.url ? from.url : undefined;
        await notify(player.guildId, channel, nowPlayingNotice(toTrack(track) ?? shown, { iconUrl, authorUrl })).catch(
          warn("now-playing notice"),
        );
      }
    }
  }

  const voiceEvent = (guildId: string, type: VoiceEventType, data: Record<string, unknown>) =>
    tell("publish voice event", publisher.voice(guildId, type, data));

  /** Guilds reconnecting after a voice drop; a second drop meanwhile joins the first. */
  const reconnecting = new Set<string>();

  /**
   * Spec #28: a dropped voice connection comes back where it was, unless the code says not to.
   * Whatever happens, a drop announced as recovering ends with reconnected or failed, so the
   * Dashboard never stays on "reconnecting". When Lavalink goes away meanwhile, bringBack ends it.
   */
  async function onVoiceClosed(player: Player, code: number, reason: string, byRemote: boolean): Promise<void> {
    const { guildId } = player;
    // Spec #28: skip a Player that is gone or no longer in voice.
    if (lavalink.getPlayer(guildId) !== player || !player.voiceChannelId || reconnecting.has(guildId)) return;
    const recovering = RECOVERABLE_VOICE_CODES.has(code) || byRemote;
    // Claimed before the first await, so a second close arriving meanwhile is ignored.
    if (recovering) reconnecting.add(guildId);
    const cut = player.queue.current;
    if (recovering && cut) player.set(DROPPED, { song: cut, positionMs: positionOf(player) });
    const session = nodeSession();
    await voiceEvent(guildId, GuildEventTypes.voiceDisconnect, { code, reason, byRemote, recovering });
    if (!recovering) return;
    const alive = () => lavalink.getPlayer(guildId) === player;
    try {
      await Bun.sleep(voiceRetryMs[0]);
      if (!alive()) throw new Error("player-gone");
      await player.connect();
      await Bun.sleep(voiceRetryMs[1]);
      if (!alive()) throw new Error("player-gone");
      const song = player.queue.current;
      const dropped = player.get<Dropped | undefined>(DROPPED);
      const place = dropped && dropped.song === song ? dropped.positionMs : undefined;
      // From here on a seek goes to the node after this one.
      player.set(DROPPED, undefined);
      // A live stream has no place to go back to.
      if (place && song?.info.isSeekable && !song.info.isStream) {
        await player.seek(place);
        // The Dashboard's clock ran on, or stands where it was paused: it learns the place the song went back to.
        await publish(player);
      }
      const resumed = Boolean(place) && !player.paused;
      const positionMs = place ?? positionOf(player);
      const title = player.queue.current?.info.title ?? null;
      await voiceEvent(guildId, GuildEventTypes.voiceReconnected, { resumed, positionMs, title });
    } catch (error) {
      // A fixed code: lavalink-client errors can carry the node's address.
      const gone = error instanceof Error && error.message === "player-gone";
      if (!gone && (isLost(player) || (await nodeLeft(session)))) return;
      await voiceEvent(guildId, GuildEventTypes.voiceReconnectFailed, { error: gone ? "player-gone" : "reconnect" });
      if (!gone) warn("voice reconnect")(error);
    } finally {
      player.set(DROPPED, undefined);
      reconnecting.delete(guildId);
    }
  }

  /** The song a play now cut goes on where it was (#191); once per play now. */
  async function resumeCut(player: Player, cut: Cut): Promise<void> {
    player.set(CUT, undefined);
    // The track start that follows is the one revision for this edit; no notice for it.
    player.set(FLAGS, { ...NO_FLAGS, dontShow: true });
    player.set(RESUMED, cut.track);
    await player.play({ clientTrack: cut.track, position: cut.positionMs, paused: false });
  }

  lavalink.on("playerSocketClosed", (player, payload) => {
    onVoiceClosed(player, payload.code, payload.reason, payload.byRemote).catch(warn("voice drop"));
  });

  lavalink.on("trackStart", (player, track) => {
    onTrackStart(player, track as LavalinkTrack | null).catch(warn("track start"));
  });
  // Spec #27: the queue ended. Without 24/7 the Bot leaves; with it the Player stays as an Idle Player.
  lavalink.on("queueEnd", (player, track, payload) => {
    // The song that was coming back could not be loaded: nothing is coming back any more.
    player.set(RECOVERING, false);
    const end = () => (is247(player) ? commit(player) : player.destroy().then(() => {}));
    const cut = player.get<Cut | undefined>(CUT);
    // #191: the song that cut another could not be loaded, and nothing is queued: the cut song goes on.
    const ended =
      cut && cut.by === track && (payload as { reason?: string }).reason === "loadFailed"
        ? resumeCut(player, cut).catch(end)
        : end();
    ended.catch(warn("queue end"));
  });
  // With songs queued the next one starts right after this event, so the cut song waits for an undo.
  lavalink.on("trackEnd", (player, track, payload) => {
    player.set(STARTED, undefined);
    const cut = player.get<Cut | undefined>(CUT);
    if (!cut || cut.by !== track) return;
    if (payload.reason === "loadFailed") player.set(CUT, { ...cut, failed: true });
    // It has played: when it repeats and fails later, the cut song is long gone.
    if (payload.reason === "finished") player.set(CUT, undefined);
  });
  lavalink.on("playerDestroy", (player, reason) => {
    publisher.gone(player.guildId).catch(warn("publish player gone"));
    // A Player that left (queue end without 24/7, /leave, kicked) is not restored after a restart.
    // One that Lavalink took down (the node failed or was destroyed) is exactly what to restore,
    // so its Listening Session goes on too (#108 review).
    if (String(reason ?? "").startsWith("Node")) return;
    history?.playerGone(player.guildId);
    snapshots?.clear(player.guildId).catch(warn("clear Queue Snapshot"));
  });

  const existing = (guildId: string) => lavalink.getPlayer(guildId) ?? null;

  /**
   * An edit names its track by index and uri; the queue may have moved since the client saw it
   * (a track ended, another tab edited). Checked synchronously, right before the change.
   */
  function checkAt(player: Player, index: number, uri: string): "invalid-index" | "stale" | null {
    const track = player.queue.tracks[index] as LavalinkTrack | undefined;
    if (!track) return "invalid-index";
    return toTrack(track)?.uri === uri ? null : "stale";
  }

  /** One /play per Guild at a time: two at once could both see an idle player and both start. */
  const locks = new Map<string, Promise<unknown>>();
  function serial<T>(guildId: string, task: () => Promise<T>): Promise<T> {
    const run = (locks.get(guildId) ?? Promise.resolve()).then(task, task);
    const settled = run.catch(() => {});
    locks.set(guildId, settled);
    void settled.then(() => {
      if (locks.get(guildId) === settled) locks.delete(guildId);
    });
    return run;
  }

  /**
   * The Player for a command that changes what plays. Bringing a lost song back would undo it, so that goes
   * first (#213). It throws when that takes too long, or ends with another song than the one it was meant for.
   */
  async function broughtBack(guildId: string): Promise<Player | null> {
    const player = existing(guildId);
    if (!player || !isLost(player)) return player;
    const song = player.queue.current;
    await Promise.race([serial(guildId, async () => {}), Bun.sleep(BROUGHT_BACK_MS)]);
    if (existing(guildId) !== player || isLost(player) || player.queue.current !== song)
      throw new Error("the song was not brought back in time");
    return player;
  }

  async function seekTo(player: Player, positionMs: number): Promise<void> {
    const dropped = player.get<Dropped | undefined>(DROPPED);
    if (dropped) player.set(DROPPED, { ...dropped, positionMs });
    await player.seek(positionMs);
    player.set(LAST_SEEK, now());
    await publish(player);
  }

  /** Spec #4: every track of a playlist, at the requested place, or played from idle. */
  async function addPlaylist(
    player: Player,
    request: PlayRequest,
    tracks: LavalinkTrack[],
    from: { name: string; url: string },
    undo: string,
  ): Promise<PlayResult> {
    const playlist: AddedPlaylist = {
      ...from,
      count: tracks.length,
      durationMs: tracks.reduce((sum, t) => sum + (t.info.duration ?? 0), 0),
      thumbnail: tracks[0]?.info.artworkUrl ?? null,
    };
    if (artwork) {
      // The reply shows the playlist's picture and display icon: asked together, never for long.
      const [thumbnail, icon] = await Promise.all([
        within(ICON_WAIT_MS * 2, artwork.playlistArt(from.url, playlist.thumbnail)).catch(() => playlist.thumbnail),
        within(ICON_WAIT_MS, artwork.icon(null, playlist.thumbnail, true)).catch(() => undefined),
      ]);
      playlist.thumbnail = thumbnail ?? playlist.thumbnail;
      playlist.icon = icon;
    }
    // The playlist's picture travels with its tracks, for the playlist_thumbnail icon (spec #67).
    for (const t of tracks) {
      const data = t.userData as Record<string, unknown>;
      t.userData = { ...data, [PLAYLIST]: { ...(data[PLAYLIST] as object), thumbnail: playlist.thumbnail } };
    }
    const at = request.next || request.skipplay ? 0 : request.position;
    if (player.queue.current) {
      const index = at === undefined ? player.queue.tracks.length : Math.min(at, player.queue.tracks.length);
      await player.queue.add(tracks, index);
      if (request.skipplay) {
        player.set(FLAGS, { ...flagsOf(player), skipplay: true });
        await player.skip();
        return { kind: "playlist", playlist, started: true, firstPosition: 1 };
      }
      await commit(player);
      return { kind: "playlist", playlist, started: false, firstPosition: index + 1, undo };
    }
    const placed = at !== undefined || request.skipplay;
    player.set(FLAGS, { ...NO_FLAGS, firstFromCommand: !placed, dontShow: Boolean(placed) });
    await player.queue.add(tracks);
    await player.play();
    return { kind: "playlist", playlist, started: true, firstPosition: 1 };
  }

  async function startOrQueue(request: PlayRequest): Promise<PlayResult> {
    const fresh = !existing(request.guildId);
    const player = playerFor(request);
    // A player created for this request must not outlive a request that plays nothing.
    const abandon = async (result: PlayResult): Promise<PlayResult> => {
      if (fresh && !player.queue.current) await player.destroy();
      return result;
    };
    let found: Awaited<ReturnType<typeof search>>;
    try {
      found = await search(player, request.query, request.requester);
    } catch {
      return abandon({ kind: "error", reason: "failed" });
    }
    if ("error" in found) return abandon({ kind: "error", reason: found.error ?? "failed" });
    const first = found.tracks[0];
    const shown = first ? toTrack(first) : null;
    if (!first || !shown) return abandon({ kind: "error", reason: "not-found" });
    // Spec #119: the console's silent mode holds for the whole Player session, from the first
    // track it actually adds (a console typo must not silence someone's Discord session).
    if (request.silent) player.set(SILENT, true);
    if (!player.connected) await player.connect();
    if (found.playlist) return addPlaylist(player, request, found.tracks, found.playlist, found.undo);
    // Where in the upcoming queue: /playnext and play-next at the head, /playat at its 0-based index
    // (clamped to the end, as v5 did), otherwise the end.
    const at = request.next ? 0 : request.position;
    if (player.queue.current) {
      if (request.skipplay) {
        // /skipplay: the new track plays now, the current one is dropped, the queue stays (spec #7).
        // No bump here: the track start that follows is the one revision for this edit.
        const track = player.queue.current;
        const rest = player.queue.tracks as LavalinkTrack[];
        const cut: Cut = {
          id: crypto.randomUUID(),
          track,
          positionMs: Math.max(0, Math.round(positionOf(player))),
          by: first,
          // With the queue looping, the skip puts the cut song at its end.
          left: player.repeatMode === "queue" ? [...rest, track] : [...rest],
        };
        player.set(CUT, cut);
        await player.queue.add(first, 0);
        player.set(FLAGS, { ...flagsOf(player), skipplay: true });
        await player.skip();
        return { kind: "started", track: shown, undo: cut.id };
      }
      const index = at === undefined ? undefined : Math.min(at, player.queue.tracks.length);
      await player.queue.add(first, index);
      await commit(player);
      artLater(player, first);
      const position = (index ?? player.queue.tracks.length - 1) + 1;
      return { kind: "queued", track: shown, position, undo: found.undo };
    }
    // From idle, /play announces in its own reply; /playnext, /playat and /skipplay never post a notice (spec #24).
    const placed = at !== undefined || request.skipplay;
    player.set(FLAGS, { ...NO_FLAGS, firstFromCommand: !placed, dontShow: Boolean(placed) });
    await player.queue.add(first);
    await player.play();
    return { kind: "started", track: shown };
  }

  return {
    /**
     * Queue Recovery (spec #21, #123): restores every Queue Snapshot whose Guild `keep` accepts;
     * the rest are cleared. Returns how many Players came back.
     */
    async recover(keep: (snapshot: QueueSnapshot) => boolean = () => true): Promise<number> {
      if (!snapshots) return 0;
      let restored = 0;
      for (const snapshot of await snapshots.all()) {
        // Away again: its return starts the next recovery.
        if (nodeSession() === undefined) break;
        if (lavalink.getPlayer(snapshot.guildId)) continue;
        if (!keep(snapshot)) {
          await snapshots.clear(snapshot.guildId).catch(warn("clear Queue Snapshot"));
          // Nothing will play here again: a session a Lavalink restart kept open ends now (#108).
          history?.playerGone(snapshot.guildId);
          continue;
        }
        // In the Guild's queue of work, so a /play arriving meanwhile waits for the restore. A
        // /play that got there first started a Player of its own: that one wins.
        const done = await serial(snapshot.guildId, async () => {
          if (lavalink.getPlayer(snapshot.guildId) || isLeaving(lavalink, snapshot.guildId)) return false;
          // Its Player may have left since the snapshots were read: then this one is cleared.
          const kept = await snapshots.get(snapshot.guildId);
          return kept !== null && restore(kept);
        }).catch((error: unknown) => {
          // One Guild's trouble is not the others'.
          warn(`recover ${snapshot.guildId}`)(error);
          return false;
        });
        if (done) restored += 1;
      }
      return restored;
    },

    /**
     * The Lavalink node went away (#209): lavalink-client keeps the Players, silent, their clocks
     * running. Each one stops where it is, and the Dashboard is told. Called again at every failed try.
     */
    nodeLost(): void {
      for (const player of lavalink.players.values()) {
        if (isLost(player)) continue;
        player.lastPosition = lastHeardAt(player);
        player.lastPositionChange = null;
        player.set(LOST_AT, Math.max(0, Math.round(player.lastPosition)));
        if (player.queue.current) void commit(player);
        else void save(player);
      }
    },

    /** The node is back, with nothing on it: every Player it lost goes on where it was. */
    async nodeBack(): Promise<void> {
      await Promise.all([...lavalink.players.values()].map((p) => serial(p.guildId, () => bringBack(p))));
    },

    guildIds: () => [...lavalink.players.keys()],

    /** Publishes every Player as it is now: Redis was away, and what was published meanwhile is lost (#209). */
    async republish(): Promise<void> {
      await Promise.all([...lavalink.players.values()].map(publish));
    },

    /** Writes every Player's snapshot with its current position (shutdown, and every few seconds). */
    async flush(): Promise<void> {
      await Promise.all([...lavalink.players.values()].map(save));
    },

    /** The /play family's autocomplete (spec #2, #69). */
    suggest: (query: string) => suggester.suggest(query),
    suggestionStats: () => suggestions.stats(),
    clearSuggestions: () => suggestions.clear(),

    play(request: PlayRequest): Promise<PlayResult> {
      return serial(request.guildId, () => startOrQueue(request));
    },

    /** v5 parity: "previous" restarts the current track; there is no history (spec #107). */
    async previous(guildId: string): Promise<boolean> {
      const player = await broughtBack(guildId);
      if (!player?.queue.current) return false;
      await seekTo(player, 0);
      return true;
    },

    /** Sets a loop mode, or with null cycles off → track → queue → off (spec #47). */
    async setLoop(guildId: string, mode: RepeatMode | null): Promise<RepeatMode | null> {
      const player = existing(guildId);
      if (!player) return null;
      const next = mode ?? CYCLE[player.repeatMode];
      await player.setRepeatMode(next);
      await publish(player);
      return next;
    },

    async shuffle(guildId: string): Promise<boolean> {
      const player = existing(guildId);
      if (!player || player.queue.tracks.length < 2) return false;
      await player.queue.shuffle();
      await commit(player);
      return true;
    },

    /** Spec #46 move inside the upcoming queue. */
    async move(guildId: string, from: number, to: number, uri: string): Promise<QueueEdit> {
      const player = existing(guildId);
      if (!player) return "invalid-index";
      const refused = checkAt(player, from, uri);
      if (refused) return refused;
      const tracks = player.queue.tracks as LavalinkTrack[];
      const next = moveTrack(tracks, from, to);
      if (!next) return "invalid-index";
      await player.queue.splice(0, tracks.length, next);
      await commit(player);
      return "ok";
    },

    async remove(guildId: string, index: number, uri: string): Promise<QueueEdit> {
      const player = existing(guildId);
      if (!player) return "invalid-index";
      const refused = checkAt(player, index, uri);
      if (refused) return refused;
      await player.queue.splice(index, 1);
      await commit(player);
      return "ok";
    },

    async clear(guildId: string): Promise<boolean> {
      const player = existing(guildId);
      if (!player) return false;
      await player.queue.splice(0, player.queue.tracks.length);
      await commit(player);
      return true;
    },

    /**
     * Plays a queued track now and keeps the rest in order. The jump is announced first so the
     * Dashboard can animate it before the list changes (spec #39); no notice for it (spec #24).
     */
    async playNow(guildId: string, index: number, uri: string): Promise<QueueEdit> {
      const player = await broughtBack(guildId);
      if (!player?.queue.current) return "invalid-index";
      const refused = checkAt(player, index, uri);
      if (refused) return refused;
      const track = player.queue.tracks[index] as LavalinkTrack;
      const jump = { fromIndex: index, title: track.info.title };
      await tell("publish queue jump", publisher.jump(guildId, player.get<number | undefined>(REVISION) ?? 0, jump));
      // The queue may have moved meanwhile.
      if (player.queue.tracks[index] !== track) return "stale";
      await player.queue.splice(index, 1);
      await player.queue.add(track, 0);
      // The track start that follows bumps the revision once for this edit.
      player.set(FLAGS, { ...flagsOf(player), dontShow: true });
      await player.skip();
      return "ok";
    },

    /**
     * Undoes one play. What it added to the queue goes, wherever it is by then, unless it plays already (#207).
     * After a play now (#191) the song it cut goes on where it was and the song that cut it is dropped: once,
     * and only while that song still plays over the queue it left, or could not be loaded and the next one plays.
     */
    undo(guildId: string, id: string): Promise<UndoResult> {
      return serial(guildId, async () => {
        const player = existing(guildId);
        if (!player) return "undo-gone";
        const tracks = player.queue.tracks as LavalinkTrack[];
        const cut = player.get<Cut | undefined>(CUT);
        if (cut?.id !== id) {
          const others = tracks.filter((t) => dataOf(t, ADDED_BY) !== id);
          if (others.length === tracks.length) return "undo-gone";
          await player.queue.splice(0, tracks.length, others);
          await commit(player);
          return "ok";
        }
        const holds = (list: LavalinkTrack[]) => tracks.length === list.length && tracks.every((t, i) => t === list[i]);
        const [next, ...after] = cut.left;
        // A looping queue also put the failed song at its end.
        const movedOn = cut.failed && player.queue.current === next && (holds(after) || holds([...after, cut.by]));
        if (!movedOn && !(player.queue.current === cut.by && holds(cut.left))) return "undo-changed";
        // Without the looping queue's copy at the end: it is about to be the current song again.
        const queue = cut.left.at(-1) === cut.track ? cut.left.slice(0, -1) : cut.left;
        if (!holds(queue)) await player.queue.splice(0, tracks.length, queue);
        await resumeCut(player, cut);
        return "ok";
      });
    },

    /** Pauses or resumes, or without `paused` does the other one; null when nothing is playing. */
    async togglePause(guildId: string, paused?: boolean): Promise<{ paused: boolean; track: Track | null } | null> {
      const player = await broughtBack(guildId);
      if (!player?.queue.current) return null;
      // Somebody else was faster.
      if (player.paused === paused) return { paused, track: toTrack(player.queue.current) };
      // lavalink-client drops the time since its last update here, and counts a pause as played.
      const positionMs = positionOf(player);
      if (player.paused) await player.resume();
      else await player.pause();
      player.lastPosition = positionMs;
      player.lastPositionChange = player.paused ? null : Date.now();
      await publish(player);
      return { paused: player.paused, track: toTrack(player.queue.current) };
    },

    /** Spec #10: with nothing queued, /skip ends playback (24/7 lands in #103). */
    async skip(guildId: string): Promise<{ kind: "skipped" } | { kind: "ended" } | null> {
      const player = await broughtBack(guildId);
      if (!player?.queue.current) return null;
      if (player.queue.tracks.length === 0) {
        // Stopping the last track ends the queue; the queue end decides between leaving and Idle.
        if (is247(player)) await player.stopPlaying(false, false);
        else await player.destroy();
        return { kind: "ended" };
      }
      player.set(FLAGS, { ...flagsOf(player), skip: true });
      await player.skip();
      return { kind: "skipped" };
    },

    async seek(guildId: string, positionMs: number): Promise<boolean> {
      const player = await broughtBack(guildId);
      if (!player?.queue.current) return false;
      await seekTo(player, positionMs);
      return true;
    },

    /** Toggles 24/7; the new value, or null when there is no Player (spec #10). */
    async setTwentyFourSeven(guildId: string): Promise<boolean | null> {
      const player = existing(guildId);
      if (!player) return null;
      const next = !is247(player);
      player.set(TWENTY_FOUR_SEVEN, next);
      await publish(player);
      return next;
    },

    async setVolume(guildId: string, volume: number): Promise<boolean> {
      const player = await broughtBack(guildId);
      if (!player) return false;
      await player.setVolume(volume);
      await publish(player);
      return true;
    },

    /** Joins (or moves to) a voice channel without playing (spec #11). */
    async join(request: Pick<PlayRequest, "guildId" | "voiceChannelId" | "textChannelId">) {
      const current = existing(request.guildId);
      if (current?.voiceChannelId === request.voiceChannelId && current.connected) return "already" as const;
      // v5 moved by destroy + recreate, losing the queue; kept for parity until queue handling (#102).
      if (current) await current.destroy();
      await playerFor(request).connect();
      return current ? ("moved" as const) : ("joined" as const);
    },

    async leave(guildId: string): Promise<boolean> {
      const player = existing(guildId);
      if (!player) return false;
      await player.destroy();
      return true;
    },

    /** What a command needs to check before acting. */
    status(guildId: string) {
      const player = existing(guildId);
      if (!player) return null;
      return {
        voiceChannelId: player.voiceChannelId,
        current: player.queue.current ? toTrack(player.queue.current) : null,
        playing: Boolean(player.queue.current) && !player.paused && !isLost(player),
        paused: player.paused,
        volume: player.volume,
        positionMs: positionOf(player),
        loop: player.repeatMode,
        twentyFourSeven: is247(player),
        queue: (player.queue.tracks as LavalinkTrack[]).map(toTrack).filter((t): t is Track => t !== null),
      };
    },
  };
}

export type Music = ReturnType<typeof createMusic>;
