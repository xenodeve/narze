"use client";

import {
  type GuildSongPage,
  GuildSongPageSchema,
  type ListeningSession,
  ListeningSessionSchema,
  type SessionEvent,
  SessionEventSchema,
  type SessionSummary,
  SessionSummarySchema,
  SocketEvents,
  type SongSharing,
  SongSharingSchema,
  type TopPlayed,
  TopPlayedSchema,
  type VoiceMostPlayed,
  VoiceMostPlayedSchema,
} from "@narze/shared";
import { useEffect } from "react";
import { answer, apiGet, apiSend, parsed } from "./api";
import { onSocketEvents } from "./socket";

/** The sessions I took part in (#108, spec #88), newest first; `q` searches server, people and tracks. */
export const listSessions = async (q = "") =>
  parsed<SessionSummary[]>(
    await answer(apiGet(`/api/sessions${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ""}`)),
    SessionSummarySchema.array(),
  );

/** One of my sessions; "missing" when it is not mine or does not exist (the Backend says 404 for both). */
export async function getSession(id: string): Promise<ListeningSession | "missing" | null> {
  const res = await answer(apiGet(`/api/sessions/${encodeURIComponent(id)}`));
  if (res?.status === 404) return "missing";
  return parsed<ListeningSession>(res, ListeningSessionSchema);
}

/** Spec #84: my top-played across every server, or a server's. */
export const topPlayed = async (of: { me: true } | { guildId: string }, limit = 5): Promise<TopPlayed[] | null> =>
  parsed<TopPlayed[]>(
    await answer(
      apiGet(
        "me" in of
          ? `/api/history/top?scope=me&limit=${limit}`
          : `/api/history/top?guildId=${encodeURIComponent(of.guildId)}&limit=${limit}`,
      ),
    ),
    TopPlayedSchema.array(),
  );

/**
 * One page of the songs played in a server (#195, #197), newest first. `before` is the last page's
 * `next`. Every play is its own song here: one played twice comes twice. null when it failed.
 */
export const guildSongs = async (guildId: string, before: string | null = null, limit = 20) =>
  parsed<GuildSongPage>(
    await answer(
      apiGet(
        `/api/guilds/${encodeURIComponent(guildId)}/songs?limit=${limit}${before ? `&before=${encodeURIComponent(before)}` : ""}`,
      ),
    ),
    GuildSongPageSchema,
  );

/** What each person in my voice channel (else the Bot's) plays most in a server (#196); null when it failed. */
export const voiceMostPlayed = async (guildId: string) =>
  parsed<VoiceMostPlayed[]>(
    await answer(apiGet(`/api/guilds/${encodeURIComponent(guildId)}/voice-most-played`)),
    VoiceMostPlayedSchema.array(),
  );

/** Whether others see which songs I played (#195); null when it could not be read. */
export const songSharing = async () =>
  parsed<SongSharing>(await answer(apiGet("/api/me/song-sharing")), SongSharingSchema);

/** On `window` once my choice is saved: the Queue beside Settings may show my name. */
export const SONG_SHARING_SAVED = "narze:song-sharing";

/** Saves my choice; null when it was not saved. */
export async function saveSongSharing(change: SongSharing): Promise<SongSharing | null> {
  const saved = await parsed<SongSharing>(
    await answer(apiSend("PUT", "/api/me/song-sharing", change)),
    SongSharingSchema,
  );
  if (saved) window.dispatchEvent(new Event(SONG_SHARING_SAVED));
  return saved;
}

/** A session I am in started a track or ended (#108); the Backend sends these to participants only. */
export function useSessionEvents(onSession: (event: SessionEvent) => void): void {
  useEffect(() => {
    const handle = (raw: unknown) => {
      const parsed = SessionEventSchema.safeParse(raw);
      if (parsed.success) onSession(parsed.data);
    };
    return onSocketEvents({ [SocketEvents.sessionUpdate]: handle, [SocketEvents.sessionEnd]: handle });
  }, [onSession]);
}

/** "15 นาที", "1 ชม. 5 นาที": how long a session has run (or ran). */
export function sessionLength(session: Pick<SessionSummary, "startTime" | "endTime">, now = Date.now()): string {
  return duration((session.endTime ?? now) - session.startTime);
}

/** A span of time to the minute: "15 นาที", "1 ชม. 5 นาที", "2 ชม.". */
export function duration(ms: number): string {
  const minutes = Math.max(0, Math.round(ms / 60_000));
  if (minutes < 60) return `${minutes} นาที`;
  const hours = Math.floor(minutes / 60);
  return minutes % 60 ? `${hours} ชม. ${minutes % 60} นาที` : `${hours} ชม.`;
}
