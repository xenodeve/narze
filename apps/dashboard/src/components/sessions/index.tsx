"use client";

import { type ListeningSession, type SessionEvent, type SessionSummary, SocketEvents } from "@narze/shared";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { SignedIn } from "@/components/catalog/browse";
import { Thinking } from "@/components/catalog/thinking";
import { GuildIcon } from "@/components/guild-icon";
import { LoadError } from "@/components/load-error";
import { PickRow } from "@/components/pick-row";
import { SearchField } from "@/components/search-field";
import type { PlayTarget } from "@/components/select-server";
import { Tabs } from "@/components/tabs";
import { initial } from "@/lib/format";
import { getSession, listSessions, sessionLength, useSessionEvents } from "@/lib/history";
import { readsWithNews } from "@/lib/newest";
import { useUserId } from "@/lib/session";
import { onSocketEvents } from "@/lib/socket";
import { useGuildIconUrl } from "@/lib/use-guilds";
import styles from "./sessions.module.css";
import { GuildTimeline } from "./timeline";

/** The Bot could not read the server's name when the session started. */
const nameOf = (s: Pick<SessionSummary, "guildName">) => s.guildName || "เซิร์ฟเวอร์ที่ไม่ทราบชื่อ";
const when = (ms: number) =>
  new Date(ms).toLocaleString("th-TH", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const summaryOf = ({ track: _, ...summary }: SessionEvent): SessionSummary => summary;

/** The session's server, by its own icon (#170); the session keeps only the name it had then. */
function SessionGuild({ session, size }: { session: Pick<SessionSummary, "guildId" | "guildName">; size: number }) {
  const iconUrl = useGuildIconUrl(useUserId(), session.guildId);
  return <GuildIcon guildId={session.guildId} name={nameOf(session)} iconUrl={iconUrl} size={size} />;
}

const Live = () => <span className={`mono ${styles.live}`}>Live</span>;

function Faces({ people }: { people: SessionSummary["participants"] }) {
  return (
    <span className={styles.faces} title={people.map((p) => p.name).join(", ")}>
      {people.slice(0, 5).map((p) =>
        p.avatarUrl ? (
          // biome-ignore lint/performance/noImgElement: 24px Discord avatars
          <img key={p.id} className={styles.face} src={p.avatarUrl} alt="" width={24} height={24} />
        ) : (
          <span key={p.id} className={styles.face} aria-hidden="true">
            {initial(p.name)}
          </span>
        ),
      )}
      <span className="num">{people.length} คน</span>
    </span>
  );
}

const VIEWS = [
  { value: "/sessions", label: "ห้องนี้" },
  { value: "/sessions?view=mine", label: "ที่ฉันฟัง" },
];

/** History (#197): what was played in the Current Guild, or the sessions I took part in; which one is in the URL. */
export function SessionsPage() {
  // useSearchParams needs a boundary. Not in the page's own file: there it waits for ever when this one cannot
  // be had, and the error of that is never said (#227).
  return (
    <Suspense>
      <SignedIn>{(play) => <History play={play} />}</SignedIn>
    </Suspense>
  );
}

function History({ play }: { play: (target: PlayTarget) => void }) {
  const mine = useSearchParams().get("view") === "mine";
  const router = useRouter();
  return (
    <>
      <div className="titlerow">
        <h1 className="ptitle">เล่นไปแล้ว</h1>
        <Tabs
          label="ประวัติของใคร"
          value={mine ? "/sessions?view=mine" : "/sessions"}
          onChange={(href) => router.replace(href, { scroll: false })}
          items={VIEWS}
        />
      </div>
      <div key={String(mine)} className="enter">
        {mine ? <SessionList /> : <GuildTimeline play={play} />}
      </div>
    </>
  );
}

/** Puts a live session into the list (newest first), or takes out one that ended without a song, as the server does. While searching, only sessions already shown. */
function upsert(list: SessionSummary[], summary: SessionSummary, searching: boolean): SessionSummary[] {
  const known = list.some((s) => s.id === summary.id);
  if (!known && searching) return list;
  const rest = list.filter((s) => s.id !== summary.id);
  if (!summary.isActive && summary.trackCount === 0) return rest;
  return [summary, ...rest].sort((a, b) => b.startTime - a.startTime);
}

/** Spec #88: the sessions I took part in; live ones update as they play. */
function SessionList() {
  const [sessions, setSessions] = useState<SessionSummary[] | null | "failed">(null);
  const [query, setQuery] = useState("");
  // Bumped when the socket is (re)connected: events sent while it was down are not replayed.
  const [epoch, setEpoch] = useState(0);
  const reads = useRef(readsWithNews<SessionSummary>());
  /** The search whose sessions are shown. */
  const shown = useRef("");
  // The search runs on the server (server name, people, tracks), a moment after typing stops.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `epoch` only asks for a fresh read
  useEffect(() => {
    let live = true;
    const load = async () => {
      const answer = await reads.current.read(() => listSessions(query));
      // Overtaken by a later search.
      if (!live || !answer) return;
      const { found, since } = answer;
      // The same search again, after a reconnect: what it found before is still worth showing.
      if (!found) return setSessions((now) => (Array.isArray(now) && shown.current === query ? now : "failed"));
      shown.current = query;
      setSessions(since.reduce((all, s) => upsert(all, s, Boolean(query.trim())), found));
    };
    const timer = setTimeout(() => void load(), query ? 250 : 0);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [query, epoch]);
  useEffect(() => onSocketEvents({ [SocketEvents.sessionReady]: () => setEpoch((n) => n + 1) }), []);
  useSessionEvents(
    useCallback(
      (event: SessionEvent) => {
        const summary = summaryOf(event);
        reads.current.tell(summary);
        setSessions((list) => (Array.isArray(list) ? upsert(list, summary, Boolean(query.trim())) : list));
      },
      [query],
    ),
  );

  return (
    <>
      <SearchField value={query} onChange={setQuery} label="ค้นหาเซสชัน" placeholder="ค้นหาด้วยชื่อเซิร์ฟเวอร์ คน หรือเพลง" />
      {sessions === null ? (
        <Thinking label="กำลังโหลดประวัติการฟัง" />
      ) : sessions === "failed" ? (
        <LoadError>โหลดประวัติไม่ได้</LoadError>
      ) : sessions.length === 0 ? (
        <p className="empty enter">
          {query.trim() ? "ไม่มีเซสชันที่ตรงกับคำค้นนี้" : "ยังไม่มีเซสชัน พอได้ฟังเพลงกับบอทในห้องเสียง ประวัติจะขึ้นที่นี่"}
        </p>
      ) : (
        <ul className="enter">
          {sessions.map((s) => (
            <li key={s.id} className="row" data-testid="session-card">
              <Link href={`/sessions/${encodeURIComponent(s.id)}`} className={`hit ${styles.session}`}>
                <SessionGuild session={s} size={44} />
                <span className="tx">
                  <span className={styles.name}>
                    <b>{nameOf(s)}</b>
                    {s.isActive ? <Live /> : null}
                  </span>
                  <small className="num">
                    {when(s.startTime)} · {s.trackCount} เพลง · {sessionLength(s)}
                  </small>
                </span>
                <Faces people={s.participants} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** Spec #88: one session — who listened and every track, each playable again in the Current Guild. */
export function SessionPage({ id }: { id: string }) {
  return <SignedIn>{(play, guild) => <SessionDetail id={id} play={play} guildId={guild?.id} />}</SignedIn>;
}

function withEvent(session: ListeningSession, event: SessionEvent): ListeningSession {
  const { trackCount: _, ...summary } = summaryOf(event);
  // An event carries only the newest track, which the session may have already.
  const { track } = event;
  const added = track && !session.tracks.some((t) => t.playedAt === track.playedAt) ? [track] : [];
  return { ...session, ...summary, tracks: [...session.tracks, ...added] };
}

function SessionDetail({ id, play, guildId }: { id: string; play: (target: PlayTarget) => void; guildId?: string }) {
  const [session, setSession] = useState<ListeningSession | "missing" | "failed" | null>(null);
  const reads = useRef(readsWithNews<SessionEvent>());
  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        const answer = await reads.current.read(async () => {
          const found = await getSession(id);
          if (!found) throw new Error("not read");
          return found;
        });
        if (!live || !answer) return;
        const { found, since } = answer;
        setSession(found === "missing" ? found : since.reduce(withEvent, found));
      } catch {
        // A refresh that fails keeps what is shown; only a first load reports it.
        if (live) setSession((shown) => (shown && shown !== "missing" ? shown : "failed"));
      }
    };
    void load();
    // Songs that started while the socket was down were missed (#212).
    const off = onSocketEvents({ [SocketEvents.sessionReady]: () => void load() });
    return () => {
      live = false;
      off();
    };
  }, [id]);
  useSessionEvents(
    useCallback(
      (event: SessionEvent) => {
        if (event.id !== id) return;
        reads.current.tell(event);
        setSession((shown) => (shown === null || typeof shown === "string" ? shown : withEvent(shown, event)));
      },
      [id],
    ),
  );
  if (session === null) return <Thinking label="กำลังโหลดเซสชัน" />;
  if (session === "missing")
    return (
      <p role="alert" className="empty">
        ไม่พบเซสชันนี้ หรือคุณไม่ได้อยู่ในเซสชันนี้
      </p>
    );
  if (session === "failed") return <LoadError>โหลดเซสชันไม่สำเร็จ</LoadError>;
  return (
    <div className="enter">
      <header className={styles.head}>
        <SessionGuild session={session} size={56} />
        <div>
          <h1 className={`ptitle ${styles.title}`}>{nameOf(session)}</h1>
          <p className={`by ${styles.facts}`}>
            <span>
              {when(session.startTime)} · {session.tracks.length} เพลง · {sessionLength(session)}
            </span>
            {session.isActive ? <Live /> : null}
          </p>
          <Faces people={session.participants} />
        </div>
      </header>
      <ol>
        {session.tracks.map((t, i) => (
          <PickRow
            // biome-ignore lint/suspicious/noArrayIndexKey: a session repeats tracks; rows are plays
            key={`${t.playedAt}-${i}`}
            guildId={guildId}
            song={{ ...t, artist: t.author, artwork: t.thumbnail }}
            note={`${t.author}, ขอโดย ${t.requester.name}`}
            onPlay={play}
            testId="session-track"
          />
        ))}
      </ol>
    </div>
  );
}
