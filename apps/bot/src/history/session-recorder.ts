import {
  GuildEventTypes,
  type Requester,
  type SessionEvent,
  SessionEventSchema,
  type SessionTrack,
  SessionTrackSchema,
} from "@narze/shared";
import { z } from "zod";

/** Spec #31: a change that could not be saved is tried again after this long, or with the next song. */
export const SESSION_RETRY_MS = 5 * 60_000;

/** One track start, as the Player saw it. */
export interface SessionPlay {
  guildName: string;
  channelId: string | null;
  /** Non-bot members in the Bot's voice channel at the start. */
  members: readonly Requester[];
  /** Whether every member can see that channel; null when it is not known (#194). */
  channelVisible: boolean | null;
  track: Omit<SessionTrack, "playedAt">;
}

/** A started track on its way to its own row (#194): its position in the session, from 0. */
export const PlayedTrackSchema = SessionTrackSchema.extend({
  seq: z.number().int().nonnegative(),
  channelVisible: z.boolean().nullable(),
});
export type PlayedTrack = z.infer<typeof PlayedTrackSchema>;

/** A session as the Bot keeps it (#194): its summary, and only the tracks Supabase does not have yet. */
export const SessionRecordSchema = SessionEventSchema.extend({ pending: z.array(PlayedTrackSchema) });
export type SessionRecord = z.infer<typeof SessionRecordSchema>;

/** `pending` stays in the Bot: it grows during an outage, and says which channels are hidden. */
const eventOf = ({ pending: _, ...event }: SessionRecord): SessionEvent => event;

export interface SessionStoreLike {
  /** Repeating a save must be harmless: a failed one is sent again. */
  save(session: SessionRecord): Promise<void>;
  /** Ends the rows these Guilds still mark active (a Bot restart: they cannot still be playing). */
  closeActive(at: number, guildIds: readonly string[]): Promise<void>;
}

export interface SessionFileLike {
  read(): Promise<SessionRecord[]>;
  write(sessions: SessionRecord[]): Promise<void>;
}

type SessionEventType = typeof GuildEventTypes.sessionUpdate | typeof GuildEventTypes.sessionEnd;

/**
 * Listening Sessions (#108, spec #31): one active per Guild, from the first track until the Bot
 * leaves voice. Every change goes to Supabase at once, so a Guild's recent songs are current (#195).
 * The local file holds each change before it is sent, and until it is saved. Each save sends only
 * the tracks not saved yet (#194), so its size does not grow with the session. A failed save stays
 * unsaved and is retried; it is never dropped (v5 dropped it before committing).
 */
export function createSessionRecorder({
  store,
  file,
  publish,
  now = Date.now,
  setTimer = (run, ms) => setTimeout(run, ms),
  log = () => {},
}: {
  store: SessionStoreLike;
  file: SessionFileLike;
  publish: (type: SessionEventType, session: SessionEvent) => void;
  now?: () => number;
  setTimer?: (run: () => void, ms: number) => unknown;
  log?: (message: string, error: unknown) => void;
}) {
  const active = new Map<string, SessionRecord>();
  /**
   * Snapshots Supabase has not seen, by id (ended ones stay here until saved). A save that finishes
   * after a newer change finds a different snapshot and leaves it unsaved.
   */
  const unsaved = new Map<string, SessionRecord>();
  /** A retry is scheduled; later failures ride on it (the timer is not reset). */
  let scheduled = false;
  let writing: Promise<void> = Promise.resolve();

  /** The file holds every session that is active or not yet saved. */
  function mirror(): Promise<void> {
    const all = new Map([...unsaved, ...[...active.values()].map((s) => [s.id, structuredClone(s)] as const)]);
    const snapshot = [...all.values()];
    writing = writing.then(() => file.write(snapshot)).catch((error) => log("write sessions file", error));
    return writing;
  }

  function retryLater(): void {
    if (scheduled) return;
    scheduled = true;
    setTimer(() => void flush(), SESSION_RETRY_MS);
  }

  /** One session's saves run one after another, so an older snapshot never lands after a newer one. */
  const chains = new Map<string, Promise<void>>();
  function save(id: string): Promise<void> {
    const run = (chains.get(id) ?? Promise.resolve()).then(() => saveNow(id));
    chains.set(id, run);
    void run.then(() => {
      if (chains.get(id) === run) chains.delete(id);
    });
    return run;
  }

  async function saveNow(id: string): Promise<void> {
    // The newest snapshot at the moment this write runs.
    const snapshot = unsaved.get(id);
    if (!snapshot) return;
    try {
      await store.save(snapshot);
      if (unsaved.get(id) === snapshot) unsaved.delete(id);
      // What this save held is stored; a track that started meanwhile is not, and stays.
      for (const newer of [unsaved.get(id), active.get(snapshot.guildId)]) {
        if (newer?.id === id) newer.pending = newer.pending.filter((t) => t.seq >= snapshot.trackCount);
      }
    } catch (error) {
      log("save session", error);
      retryLater();
    }
  }

  async function flush(): Promise<void> {
    scheduled = false;
    await Promise.all([...unsaved.keys()].map(save));
    await mirror();
  }

  function touch(session: SessionRecord): void {
    unsaved.set(session.id, structuredClone(session));
  }

  function join(session: SessionRecord, who: Requester, at: number): void {
    if (session.participants.some((p) => p.id === who.id)) return;
    session.participants.push({ id: who.id, name: who.name, avatarUrl: who.avatarUrl, joinedAt: at });
  }

  return {
    /**
     * `recovered`: Queue Recovery restarted the track, which is no second play. A session still open (a Lavalink
     * restart kept it) already holds it. A Bot restart closed the one that does, so a new one starts without it:
     * who listens is live again, and the song is not counted twice (#212).
     */
    async trackStarted(guildId: string, play: SessionPlay, recovered = false): Promise<void> {
      if (recovered && active.has(guildId)) return;
      const at = now();
      let session = active.get(guildId);
      const isNew = !session;
      if (!session) {
        session = {
          id: `${guildId}-${at}`,
          guildId,
          guildName: play.guildName,
          channelId: play.channelId,
          startTime: at,
          endTime: null,
          isActive: true,
          trackCount: 0,
          track: null,
          pending: [],
          participants: [],
        };
        active.set(guildId, session);
      }
      // The Bot may have moved channels, and the name may have arrived late.
      session.channelId = play.channelId ?? session.channelId;
      if (play.guildName) session.guildName = play.guildName;
      if (!recovered) {
        session.track = { ...play.track, playedAt: at };
        session.pending.push({ ...session.track, seq: session.trackCount, channelVisible: play.channelVisible });
        session.trackCount += 1;
      }
      for (const member of play.members) join(session, member, at);
      join(session, play.track.requester, at);
      touch(session);
      // In the file before any save: a Bot that dies halfway through one sends the song again.
      await mirror();
      // The grid reads a new session as soon as it hears of it. A later track is announced first:
      // open tabs do not wait for the database.
      if (!isNew) publish(GuildEventTypes.sessionUpdate, eventOf(session));
      await save(session.id);
      await mirror();
      if (isNew) publish(GuildEventTypes.sessionUpdate, eventOf(session));
    },

    async ended(guildId: string): Promise<void> {
      const session = active.get(guildId);
      if (!session) return;
      active.delete(guildId);
      session.isActive = false;
      session.endTime = now();
      touch(session);
      await mirror();
      await save(session.id);
      await mirror();
      publish(GuildEventTypes.sessionEnd, eventOf(session));
    },

    /** Writes every unsaved change now (shutdown). */
    flush,

    /**
     * Bot start (AC1): sessions the file still holds as active end with the restart time, everything
     * unsaved is saved, and rows the table still marks active are closed (a crash lost their file).
     */
    async restore(guildIds: readonly string[]): Promise<void> {
      const at = now();
      const ended: SessionRecord[] = [];
      for (const session of await file.read().catch(() => [] as SessionRecord[])) {
        if (session.isActive) {
          session.isActive = false;
          session.endTime = at;
        }
        ended.push(session);
        touch(session);
      }
      await flush();
      // Open tabs may still show them as Live; tell their participants they ended. One that ended
      // before the stop may have been announced already: the Dashboard takes the same event twice.
      for (const session of ended) publish(GuildEventTypes.sessionEnd, eventOf(session));
      await store.closeActive(at, guildIds).catch((error) => log("close active sessions", error));
    },
  };
}

export type SessionRecorder = ReturnType<typeof createSessionRecorder>;
