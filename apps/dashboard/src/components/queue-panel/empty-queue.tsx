"use client";

import { PlusSignIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { type GuildSong, type PlayerState, SocketEvents, trackKey, type VoiceMostPlayed } from "@narze/shared";
import { type ReactNode, type RefObject, useEffect, useId, useRef, useState } from "react";
import { Cover } from "@/components/cover";
import { LoadError } from "@/components/load-error";
import { formatTime } from "@/components/now-playing/progress";
import { SkeletonRows } from "@/components/skeleton";
import { ago } from "@/lib/format";
import { guildSongs, SONG_SHARING_SAVED, voiceMostPlayed } from "@/lib/history";
import { onSocketEvents } from "@/lib/socket";
import { useFocusHandover } from "@/lib/use-focus-handover";
import type { Permission } from "@/lib/use-player";
import styles from "./queue-panel.module.css";

/** Recent songs shown. */
const RECENT = 3;
/** Every play is its own entry, so far more are asked for than shown: one song may fill many. */
const recentSongs = async (guildId: string) => (await guildSongs(guildId, null, 50))?.songs ?? null;

/** Whether any of it is on screen: not in a hidden tab, column or sheet, nor in a browser tab behind another. */
function useOnScreen(root: RefObject<HTMLElement | null>): boolean {
  const [onScreen, setOnScreen] = useState(false);
  useEffect(() => {
    if (!root.current) return;
    let inView = false;
    const tell = () => setOnScreen(inView && !document.hidden);
    const observer = new IntersectionObserver((entries) => {
      inView = entries.at(-1)?.isIntersecting ?? false;
      tell();
    });
    observer.observe(root.current);
    document.addEventListener("visibilitychange", tell);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", tell);
    };
  }, [root]);
  return onScreen;
}

/** `retrying` is a list that failed and was asked for again. */
type Answer<T> = T[] | "loading" | "retrying" | "failed";

/**
 * One list, asked for while it is `wanted`: once, and again when `change` says it may be different. A
 * refresh that fails keeps what is shown.
 */
function useAnswer<T>(
  ask: (guildId: string) => Promise<T[] | null>,
  guildId: string,
  wanted: boolean,
  change: string,
): [answer: Answer<T>, retry: () => void] {
  const [answer, setAnswer] = useState<Answer<T>>("loading");
  const [tries, setTries] = useState(0);
  const asked = useRef("");
  const sent = useRef(0);
  const landed = useRef(0);
  const now = `${tries} ${change}`;
  useEffect(() => {
    if (!wanted || asked.current === now) return;
    asked.current = now;
    const mine = ++sent.current;
    void ask(guildId).then((found) => {
      // Overtaken by the answer to a later request.
      if (mine < landed.current) return;
      landed.current = mine;
      setAnswer((was) => found ?? (Array.isArray(was) ? was : "failed"));
    });
  }, [ask, guildId, wanted, now]);
  const retry = () => {
    setAnswer("retrying");
    setTries((n) => n + 1);
  };
  return [answer, retry];
}

/** When what is in it leaves with the focus, as a song does once it plays, the Queue's heading gets it. */
function HandOver({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  useFocusHandover(root, () => document.querySelector<HTMLElement>("#queue-title"));
  return <div ref={root}>{children}</div>;
}

type Add = (title: string, uri: string) => Promise<void>;

function SongPick({
  song,
  who,
  what,
  playing,
  onAdd,
}: {
  song: Pick<GuildSong, "title" | "uri" | "thumbnail" | "durationMs">;
  /** Whose song it is; gives way first when the row is narrow. */
  who: string;
  what: string;
  /** Something plays, so this one goes after it. */
  playing: boolean;
  /** Null without Control Permission. */
  onAdd: Add | null;
}) {
  const [adding, setAdding] = useState(false);
  const add = async () => {
    // A second press while the first is on its way is not a second song.
    if (adding || !onAdd) return;
    setAdding(true);
    await onAdd(song.title, song.uri);
    setAdding(false);
  };
  return (
    <li className={styles.pick} data-testid="song-pick">
      <Cover artwork={song.thumbnail} uri={song.uri} />
      <span className={styles.text}>
        <span className={styles.trackTitle}>{song.title}</span>
        <span className={styles.note}>
          {adding ? (
            "กำลังเพิ่ม"
          ) : (
            <>
              {who ? <span className={styles.who}>{who}</span> : null} <span className="num">{what}</span>
            </>
          )}
        </span>
      </span>
      {onAdd ? (
        <HandOver>
          <button
            type="button"
            className={styles.add}
            // Not `disabled`, which would drop the focus.
            aria-disabled={adding || undefined}
            aria-label={playing ? `เพิ่ม ${song.title} ต่อคิว` : `เล่น ${song.title}`}
            title={playing ? "เพิ่มต่อคิว" : "เล่น"}
            onClick={() => void add()}
          >
            {playing ? (
              <HugeiconsIcon icon={PlusSignIcon} size={20} strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16">
                <path d="M5 3l8 5-8 5z" fill="currentColor" />
              </svg>
            )}
          </button>
        </HandOver>
      ) : (
        <span className={`num ${styles.length}`}>{formatTime(song.durationMs)}</span>
      )}
    </li>
  );
}

/** One of the two lists. Without a song there is nothing to say about it. */
function Songs({
  title,
  failure,
  answer,
  onRetry,
  children,
}: {
  title: string;
  failure: string;
  answer: Answer<unknown>;
  onRetry: () => void;
  children: ReactNode[];
}) {
  const id = useId();
  if (Array.isArray(answer) && children.length === 0) return null;
  return (
    <section aria-labelledby={id}>
      <h3 id={id} className={styles.lead}>
        {title}
      </h3>
      {answer === "failed" ? (
        <HandOver>
          <LoadError onRetry={onRetry}>{failure}</LoadError>
        </HandOver>
      ) : answer === "retrying" ? (
        <Waiting />
      ) : (
        <ul className={styles.list}>{children}</ul>
      )}
    </section>
  );
}

function Waiting() {
  return (
    <div role="status" aria-busy="true" aria-label="กำลังโหลดเพลงแนะนำ">
      <SkeletonRows rows={RECENT} />
    </div>
  );
}

/**
 * What the Queue shows while it is empty, under its heading, in the desktop column and in the phone's
 * Queue sheet alike: an invitation, the song each person in the voice channel plays most here (#196),
 * and the songs played lately (#195). A song is in it once, and not while it plays. Mounted per Guild.
 */
export function EmptyQueue({
  guildId,
  state,
  permission,
  onAdd,
}: {
  guildId: string;
  state: PlayerState | null;
  permission: Permission;
  /** Adds a song and says how it went: this leaves the page once the Queue has one. */
  onAdd: Add;
}) {
  const root = useRef<HTMLDivElement>(null);
  const current = state?.current ?? null;
  const playing = current ? trackKey(current.title, current.author) : "";

  // Nothing says that a song was saved. It is saved as it starts, so the one before it is there by the
  // time another plays, and the one that plays now is left out below whether it is there or not.
  const [voice, setVoice] = useState(0);
  const [both, setBoth] = useState(0);
  useEffect(() => {
    const refresh = () => setBoth((n) => n + 1);
    const off = onSocketEvents({
      [SocketEvents.voiceChannels]: (raw: unknown) => {
        if ((raw as { guildId?: string } | null)?.guildId === guildId) setVoice((n) => n + 1);
      },
      // Whatever changed while the connection was down was not heard.
      [SocketEvents.sessionReady]: refresh,
    });
    window.addEventListener(SONG_SHARING_SAVED, refresh);
    return () => {
      off();
      window.removeEventListener(SONG_SHARING_SAVED, refresh);
    };
  }, [guildId]);
  // Just cleared here, the Queue is not empty until the server says so.
  const wanted = useOnScreen(root) && !state?.queue.length;
  // How long ago a song played is worked out as it is drawn, and nothing else may happen for hours.
  const [, setMinutes] = useState(0);
  useEffect(() => {
    if (!wanted) return;
    const timer = setInterval(() => setMinutes((n) => n + 1), 60_000);
    return () => clearInterval(timer);
  }, [wanted]);
  const played = `${both} ${playing}`;
  const [songs, retrySongs] = useAnswer<GuildSong>(recentSongs, guildId, wanted, played);
  const [most, retryMost] = useAnswer<VoiceMostPlayed>(
    voiceMostPlayed,
    guildId,
    wanted,
    `${played} ${voice} ${state?.voiceChannelId}`,
  );

  /** Two people may play the same song most: one row with both. */
  const favourites = new Map<string, { song: VoiceMostPlayed; names: string[] }>();
  for (const song of Array.isArray(most) ? most : []) {
    const key = trackKey(song.title, song.author);
    const same = favourites.get(key);
    if (same) same.names.push(song.person.name);
    else if (key !== playing) favourites.set(key, { song, names: [song.person.name] });
  }
  const recent = new Map<string, GuildSong>();
  for (const song of Array.isArray(songs) ? songs : []) {
    const key = trackKey(song.title, song.author);
    if (key !== playing && !favourites.has(key) && !recent.has(key)) recent.set(key, song);
  }

  // Both at once the first time, so that neither pushes the other down as it lands.
  const waiting = songs === "loading" || most === "loading";
  const some = waiting || favourites.size + recent.size > 0;
  const add = permission.canControl ? onAdd : null;
  return (
    <div ref={root} className={styles.empty} data-testid="empty-queue">
      <p className={styles.invitation}>
        {add
          ? `ค้นหาเพลงที่อยากฟัง${some ? " หรือหยิบเพลงที่เพื่อนในห้องฟังกัน" : ""}`
          : permission.reason === "join-voice"
            ? "เข้าห้องเสียงแล้วมาเลือกเพลงกัน"
            : "เข้าห้องเสียงเดียวกับบอทแล้วมาเลือกเพลงกัน"}
        {add && current && state?.loop === "off"
          ? ` ถ้าไม่มีเพลงต่อ ${state.twentyFourSeven ? "บอทจะหยุดรอ" : "บอทจะออกจากห้องเสียง"}`
          : ""}
      </p>
      {waiting ? (
        <Waiting />
      ) : songs === "failed" && most === "failed" ? (
        <HandOver>
          <LoadError
            onRetry={() => {
              retryMost();
              retrySongs();
            }}
          >
            โหลดเพลงแนะนำไม่ได้
          </LoadError>
        </HandOver>
      ) : (
        <>
          <Songs title="คนในห้องเสียงชอบเปิด" failure="โหลดเพลงของคนในห้องเสียงไม่ได้" answer={most} onRetry={retryMost}>
            {[...favourites].map(([key, { song, names }]) => (
              <SongPick
                key={key}
                song={song}
                who={names.join(", ")}
                what="เปิดบ่อยสุด"
                playing={current !== null}
                onAdd={add}
              />
            ))}
          </Songs>
          <Songs title="ล่าสุดในห้องนี้" failure="โหลดเพลงล่าสุดไม่ได้" answer={songs} onRetry={retrySongs}>
            {[...recent].slice(0, RECENT).map(([key, song]) => {
              // Null when that person keeps their name to themselves.
              const who = song.requester?.name ?? "";
              return (
                <SongPick
                  key={key}
                  song={song}
                  who={who}
                  what={`${who ? "เลือก" : "เล่น"} ${ago(song.playedAt)}`}
                  playing={current !== null}
                  onAdd={add}
                />
              );
            })}
          </Songs>
        </>
      )}
    </div>
  );
}
