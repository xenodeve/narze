import type {
  GuildSongPage,
  ListeningSession,
  Requester,
  SessionSummary,
  SessionTrack,
  TopPlayed,
  TopSong,
  VoiceMostPlayed,
} from "@narze/shared";
import { Inject, Injectable } from "@nestjs/common";
import type { SupabaseClient } from "@supabase/supabase-js";
import { allRows, check } from "../supabase-check";
import { SUPABASE } from "../tokens";

interface SessionRow {
  id: string;
  guild_id: string;
  guild_name: string;
  channel_id: string | null;
  start_time: number;
  end_time: number | null;
  is_active: boolean;
  participants: ListeningSession["participants"];
  track_count: number;
}
interface SessionTrackRow {
  title: string;
  author: string;
  uri: string;
  thumbnail: string | null;
  duration_ms: number;
  played_at: number;
  requester_id: string;
  requester_name: string;
  requester_avatar_url: string | null;
}
/** The person's columns are null together, when they turned sharing off. */
interface GuildSongRow {
  id: string;
  title: string;
  author: string;
  uri: string;
  thumbnail: string | null;
  duration_ms: number;
  played_at: number;
  requester_id: string | null;
  requester_name: string | null;
  requester_avatar_url: string | null;
}
interface MostPlayedRow {
  requester_id: string;
  title: string;
  author: string;
  uri: string;
  thumbnail: string | null;
  duration_ms: number;
  play_count: number;
}
type GuildTopRow = Omit<MostPlayedRow, "requester_id">;
interface TopRow {
  track_id: string;
  title: string;
  artist: string;
  uri: string;
  thumbnail: string | null;
  duration_ms: number;
  source: string;
  is_music: boolean;
  is_video: boolean;
  play_count: number;
  last_played_at: string;
}
/** An ended session without a song is what a Bot restart leaves when the song it brought back was the last (#212). */
const HAS_SONGS = "is_active.eq.true,track_count.gt.0";
const SUMMARY = "id, guild_id, guild_name, channel_id, start_time, end_time, is_active, participants, track_count";
// Not channel_visible: whether a voice channel was hidden stays on the server (#194).
const TRACK =
  "title, author, uri, thumbnail, duration_ms, played_at, requester_id, requester_name, requester_avatar_url";

const summaryOf = (row: SessionRow): SessionSummary => ({
  id: row.id,
  guildId: row.guild_id,
  guildName: row.guild_name,
  channelId: row.channel_id,
  startTime: Number(row.start_time),
  endTime: row.end_time === null ? null : Number(row.end_time),
  isActive: row.is_active,
  participants: row.participants,
  trackCount: row.track_count,
});
const trackOf = (row: SessionTrackRow): SessionTrack => ({
  title: row.title,
  author: row.author,
  uri: row.uri,
  thumbnail: row.thumbnail,
  durationMs: Number(row.duration_ms),
  playedAt: Number(row.played_at),
  requester: { id: row.requester_id, name: row.requester_name, avatarUrl: row.requester_avatar_url },
});

/** Where a page of a Guild's songs starts: just below this one. */
export interface SongCursor {
  playedAt: number;
  id: string;
}
const CURSOR = /^(\d{1,15})_([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/;
/** The cursor a client sent back; null when it is not one of ours. */
export function songCursor(raw: unknown): SongCursor | null {
  const match = typeof raw === "string" ? CURSOR.exec(raw) : null;
  return match?.[1] && match[2] ? { playedAt: Number(match[1]), id: match[2] } : null;
}

/**
 * Listening Sessions and Play History (#108), read for the Dashboard. A session is only ever read
 * for one of its participants: everyone else is told it does not exist.
 */
@Injectable()
export class HistoryStore {
  constructor(@Inject(SUPABASE) private readonly db: SupabaseClient) {}

  /** `q` searches the server name, the people and the tracks (case-insensitive). */
  async sessionsOf(discordId: string, q = "", limit = 50): Promise<SessionSummary[]> {
    const words = q.trim();
    const query = words
      ? this.db.rpc("search_sessions", { p_user: discordId, p_words: words }).select(SUMMARY)
      : this.db.from("listening_sessions").select(SUMMARY).contains("participant_ids", [discordId]);
    const { data, error } = await query.or(HAS_SONGS).order("start_time", { ascending: false }).limit(limit);
    check("list sessions", error);
    return ((data ?? []) as SessionRow[]).map(summaryOf);
  }

  /** `viewer` null is an Admin (#111): any session opens; a user sees only sessions they were in. */
  async session(viewer: string | null, id: string): Promise<ListeningSession | null> {
    let query = this.db.from("listening_sessions").select(SUMMARY).eq("id", id);
    if (viewer !== null) query = query.contains("participant_ids", [viewer]);
    const { data, error } = await query.maybeSingle();
    check("read session", error);
    if (!data) return null;
    const { trackCount: _, ...session } = summaryOf(data as SessionRow);
    const tracks = await allRows<SessionTrackRow>("read session tracks", (from, to) =>
      this.db.from("listening_session_tracks").select(TRACK).eq("session_id", id).order("seq").range(from, to),
    );
    return { ...session, tracks: tracks.map(trackOf) };
  }

  /** A Guild's sessions, newest first, for Admins (#111, spec #111). */
  async sessionsIn(guildId: string, limit = 50): Promise<SessionSummary[]> {
    const { data, error } = await this.db
      .from("listening_sessions")
      .select(SUMMARY)
      .eq("guild_id", guildId)
      .or(HAS_SONGS)
      .order("start_time", { ascending: false })
      .limit(limit);
    check("list guild sessions", error);
    return ((data ?? []) as SessionRow[]).map(summaryOf);
  }

  /**
   * The songs a Guild's members may see (#195, #197). Which songs, and whose name goes with them, is
   * decided in SQL (migration 20261223110000_guild_songs), so what is hidden never gets here.
   */
  async guildSongs(guildId: string, limit: number, before: SongCursor | null): Promise<GuildSongPage> {
    const { data, error } = await this.db
      .rpc("guild_songs_page", {
        p_guild: guildId,
        // One more than asked for tells whether there is a next page.
        p_limit: limit + 1,
        ...(before ? { p_before_at: before.playedAt, p_before_id: before.id } : {}),
      })
      .order("played_at", { ascending: false })
      .order("id", { ascending: false });
    check("list guild songs", error);
    const rows = (data ?? []) as GuildSongRow[];
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    return {
      songs: page.map((r) => ({
        id: r.id,
        title: r.title,
        author: r.author,
        uri: r.uri,
        thumbnail: r.thumbnail,
        durationMs: Number(r.duration_ms),
        playedAt: Number(r.played_at),
        requester:
          r.requester_id === null
            ? null
            : { id: r.requester_id, name: r.requester_name ?? "", avatarUrl: r.requester_avatar_url },
      })),
      next: rows.length > limit && last ? `${last.played_at}_${last.id}` : null,
    };
  }

  /** The song each of these people played most in a Guild (#196), under the same rules, decided in SQL too. */
  async mostPlayedBy(guildId: string, people: Requester[]): Promise<VoiceMostPlayed[]> {
    if (people.length === 0) return [];
    const { data, error } = await this.db.rpc("guild_most_played", {
      p_guild: guildId,
      p_users: people.map((p) => p.id),
    });
    check("most played in voice", error);
    const songs = new Map(((data ?? []) as MostPlayedRow[]).map((r) => [r.requester_id, r]));
    return people.flatMap((person) => {
      const song = songs.get(person.id);
      if (!song) return [];
      return [
        {
          person,
          title: song.title,
          author: song.author,
          uri: song.uri,
          thumbnail: song.thumbnail,
          durationMs: Number(song.duration_ms),
          playCount: Number(song.play_count),
        },
      ];
    });
  }

  /** A Guild's most played songs for its members (#195), under the same rules: Play History knows no channels. */
  async guildTop(guildId: string, limit: number): Promise<TopSong[]> {
    const { data, error } = await this.db.rpc("guild_top_played", { p_guild: guildId, p_limit: limit });
    check("guild top played", error);
    return ((data ?? []) as GuildTopRow[]).map((r) => ({
      title: r.title,
      artist: r.author,
      uri: r.uri,
      thumbnail: r.thumbnail,
      durationMs: Number(r.duration_ms),
      playCount: Number(r.play_count),
    }));
  }

  /** Spec #84: most played first. `guildId` "" means across every Guild, `discordId` "" every user. */
  top(guildId: string, discordId: string, limit = 20): Promise<TopPlayed[]> {
    return this.plays(guildId, discordId, "play_count", limit);
  }

  /** Spec #114: the same rows, last played first (an Admin's view of a user or a Guild). */
  recent(guildId: string, discordId: string, limit = 50): Promise<TopPlayed[]> {
    return this.plays(guildId, discordId, "last_played_at", limit);
  }

  private async plays(
    guildId: string,
    discordId: string,
    first: "play_count" | "last_played_at",
    limit: number,
  ): Promise<TopPlayed[]> {
    const { data, error } = await this.db
      .from("play_history")
      .select(
        "track_id, title, artist, uri, thumbnail, duration_ms, source, is_music, is_video, play_count, last_played_at",
      )
      .eq("guild_id", guildId)
      .eq("discord_id", discordId)
      .order(first, { ascending: false })
      .order(first === "play_count" ? "last_played_at" : "play_count", { ascending: false })
      .limit(limit);
    check("top played", error);
    return ((data ?? []) as TopRow[]).map((r) => ({
      trackId: r.track_id,
      title: r.title,
      artist: r.artist,
      uri: r.uri,
      thumbnail: r.thumbnail,
      durationMs: Number(r.duration_ms),
      source: r.source,
      isMusic: r.is_music,
      isVideo: r.is_video,
      playCount: r.play_count,
      lastPlayedAt: r.last_played_at,
    }));
  }
}
