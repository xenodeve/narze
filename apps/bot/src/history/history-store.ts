import type { SupabaseClient } from "@supabase/supabase-js";
import type { SessionRecord } from "./session-recorder";

/** One track start for Play History (spec #33): what the three rows are keyed and labelled by. */
export interface PlayRecord {
  trackId: string;
  title: string;
  artist: string;
  uri: string;
  thumbnail: string | null;
  durationMs: number;
  source: string;
  isMusic: boolean;
  isVideo: boolean;
}

/** Listening Sessions and Play History in Supabase (#108), written by the Bot in both Runtime Modes. */
export function createSupabaseHistoryStore(db: SupabaseClient) {
  return {
    /** The session's row, then one row per track not saved yet (#194), which refer to it. */
    async save(session: SessionRecord): Promise<void> {
      const { error } = await db.from("listening_sessions").upsert({
        id: session.id,
        guild_id: session.guildId,
        guild_name: session.guildName,
        channel_id: session.channelId,
        start_time: session.startTime,
        end_time: session.endTime,
        is_active: session.isActive,
        participants: session.participants,
        participant_ids: session.participants.map((p) => p.id),
        track_count: session.trackCount,
        updated_at: new Date().toISOString(),
      });
      if (error) throw new Error(`save session: ${error.message}`);
      if (session.pending.length === 0) return;
      const { error: tracksError } = await db.from("listening_session_tracks").upsert(
        session.pending.map((t) => ({
          session_id: session.id,
          seq: t.seq,
          guild_id: session.guildId,
          title: t.title,
          author: t.author,
          uri: t.uri,
          thumbnail: t.thumbnail,
          duration_ms: t.durationMs,
          played_at: t.playedAt,
          requester_id: t.requester.id,
          requester_name: t.requester.name,
          requester_avatar_url: t.requester.avatarUrl,
          channel_visible: t.channelVisible,
        })),
        // A retry may send a track that did get through the first time.
        { onConflict: "session_id,seq", ignoreDuplicates: true },
      );
      if (tracksError) throw new Error(`save session tracks: ${tracksError.message}`);
    },

    async closeActive(at: number, guildIds: readonly string[]): Promise<void> {
      // The ids travel in the request URL: a large Bot's Guilds go in batches.
      for (let i = 0; i < guildIds.length; i += 100) {
        const { error } = await db
          .from("listening_sessions")
          .update({ is_active: false, end_time: at, updated_at: new Date().toISOString() })
          .eq("is_active", true)
          .in("guild_id", guildIds.slice(i, i + 100));
        if (error) throw new Error(`close sessions: ${error.message}`);
      }
    },

    async recordPlay(guildId: string, discordId: string, play: PlayRecord): Promise<void> {
      const { error } = await db.rpc("record_play", { p_guild: guildId, p_user: discordId, p_track: play });
      if (error) throw new Error(`record play: ${error.message}`);
    },
  };
}

export type HistoryStore = ReturnType<typeof createSupabaseHistoryStore>;
