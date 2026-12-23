"use client";

import type { SearchAlbum, SearchArtist, SearchResponse, SearchSource, SearchTrack } from "@narze/shared";
import Link from "next/link";
import { type ReactNode, useEffect, useId, useState } from "react";
import { Cover } from "@/components/cover";
import { LikeButton } from "@/components/like-button";
import { LoadError } from "@/components/load-error";
import { formatTime } from "@/components/now-playing/progress";
import type { PlayTarget } from "@/components/select-server";
import { isSoundCloudLink, isSpotifyCollectionLink, searchCatalog, sourceBadge, useSources } from "@/lib/catalog";
import { REASON_TH } from "@/lib/control";
import { useSession } from "@/lib/session";
import { usePlayer } from "@/lib/use-player";
import pill from "@/styles/pill-tabs.module.css";
import styles from "./catalog.module.css";
import { Thinking } from "./thinking";

/** Each source says in plain words what it searches (#176): no internal names like "Lavalink". */
export const SOURCES: Array<{ value: SearchSource; label: string; hint: string }> = [
  { value: "spotify-api", label: "Spotify", hint: "ค้นจาก Spotify โดยตรง ได้ทั้งเพลง ศิลปิน และอัลบั้ม" },
  { value: "spotify", label: "Spotify ผ่านบอท", hint: "ค้นเพลงจาก Spotify ผ่านบอท แล้วเล่นจากแหล่งที่บอทหาเจอ" },
  { value: "youtube", label: "YouTube", hint: "ค้นทุกคลิปบน YouTube" },
  { value: "youtubemusic", label: "YouTube Music", hint: "ค้นเพลงบน YouTube Music" },
];

/** Spec #85: a YouTube/Spotify playlist link plays as one item ("Play Playlist"). */
const isPlaylistLink = (text: string) => /^https?:\/\/\S+(list=|\/playlist\/|\/album\/)/i.test(text.trim());
const isLink = (text: string) => /^https?:\/\//i.test(text.trim());

/** Where an artist card goes: Spotify artists have a page, YouTube channels theirs. */
const artistHref = (a: SearchArtist) => (a.youtubeUrl ? `/channel/${a.id}` : `/artist/${a.id}`);

/** An artist's or album's picture in the best match; the first letter when there is none. */
function Art({ className, image, name }: { className: string | undefined; image?: string | null; name: string }) {
  return image ? (
    // biome-ignore lint/performance/noImgElement: covers from the Spotify/YouTube CDNs
    <img className={className} src={image} alt="" width={208} height={208} loading="lazy" />
  ) : (
    <span className={className} aria-hidden="true">
      {Array.from(name)[0] ?? "♪"}
    </span>
  );
}

function PlusIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16">
      <path d="M8 3v10M3 8h10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

/** Whose song it is and where it comes from, under its title. */
function TrackSub({ track, time = false }: { track: SearchTrack; time?: boolean }) {
  return (
    <span className={styles.sub}>
      <span className={styles.artist}>{track.artist}</span>
      {time ? <span className={`num ${styles.length}`}>{formatTime(track.duration)}</span> : null}
      <span className={`mono ${styles.badge}`}>{sourceBadge(track)}</span>
      {track.isVideo ? <span className={`mono ${styles.badge}`}>VIDEO</span> : null}
    </span>
  );
}

/** The round "+" at the end of a song's row: adds it to the end of the Queue. */
export function AddButton({ title, onClick }: { title: string; onClick: () => void }) {
  return (
    <button type="button" className={styles.add} onClick={onClick} aria-label={`เพิ่ม ${title} ต่อคิว`} title="เพิ่มต่อคิว">
      <PlusIcon />
    </button>
  );
}

/** A song in a list: like it, play it next, or add it to the end of the Queue (#190). */
export function SongRow({ track, onPlay }: { track: SearchTrack; onPlay: (item: PlayTarget) => void }) {
  const item = { title: track.title, query: track.uri };
  return (
    <li className={styles.row} data-testid="song-row">
      <Cover artwork={track.thumbnail} uri={track.uri} />
      <span className={styles.text}>
        <span className={styles.title}>{track.title}</span>
        <TrackSub track={track} />
      </span>
      <span className={`num ${styles.time}`}>{formatTime(track.duration)}</span>
      <LikeButton track={track} size={28} />
      <button
        type="button"
        className={styles.next}
        onClick={() => onPlay({ ...item, how: "next" })}
        aria-label={`เล่นถัดไป: ${track.title}`}
      >
        เล่นถัดไป
      </button>
      <AddButton title={track.title} onClick={() => onPlay(item)} />
    </li>
  );
}

/** Said before "เล่นเลย" is pressed (#191): the song it would cut, or why it cannot. Mounted per Guild. */
function CutNote({ guildId }: { guildId: string }) {
  const session = useSession();
  const view = usePlayer(guildId, session.status === "signed-in" ? session.userId : "");
  if (view.status !== "ready") return CUT_UNKNOWN;
  if (!view.permission.canControl) return REASON_TH[view.permission.reason];
  // Paused counts: it is cut all the same.
  const current = view.state?.current;
  return current ? `เล่นเลย จะตัดเพลง “${current.title}” ที่เล่นอยู่` : "ตอนนี้ไม่มีเพลงเล่นอยู่";
}
const CUT_UNKNOWN = "เล่นเลย จะตัดเพลงที่เล่นอยู่ ถ้ามี";

/**
 * The best match as a large card (#190): its cover, and what people came to do as real buttons. An
 * artist has a page instead; an album has one too, and goes in the Queue whole. Only a song plays
 * now (#191): the Bot can undo that for one song, not for an album.
 */
function TopResult({
  result,
  guildId,
  onPlay,
}: {
  result: TopResultData;
  guildId?: string;
  onPlay: (item: PlayTarget) => void;
}) {
  const noteId = useId();
  const playsNow = result.type === "track";
  // Spec #90: the top result says how well it matched.
  const percent = Math.min(100, Math.round(result.score * 100));
  const { name, query, page } = cardOf(result);
  return (
    <section className={styles.top} data-testid="top-result" aria-labelledby={`${noteId}-title`}>
      {result.type === "track" ? (
        <Cover className={styles.cover} size={208} artwork={result.data.thumbnail} uri={result.data.uri} />
      ) : (
        <Art
          className={`${styles.cover} ${result.type === "artist" ? styles.round : ""}`}
          image={result.data.imageUrl}
          name={name}
        />
      )}
      <div className={styles.about}>
        <p className={styles.kicker}>
          ผลลัพธ์ที่ตรงที่สุด · <span className="num">ตรง {percent}%</span>
        </p>
        <h2 id={`${noteId}-title`} className={styles.topName}>
          {page ? <Link href={page.href}>{name}</Link> : name}
        </h2>
        {result.type === "track" ? <TrackSub track={result.data} time /> : null}
        {result.type === "album" ? (
          <span className={styles.sub}>
            {result.data.artistName}
            {result.data.releaseDate ? ` · ${result.data.releaseDate.slice(0, 4)}` : ""}
          </span>
        ) : null}
      </div>
      <div className={styles.actions}>
        {query && playsNow ? (
          <button
            type="button"
            className={`${styles.action} ${styles.main}`}
            onClick={() => onPlay({ title: name, query, how: "now" })}
            aria-describedby={noteId}
          >
            <svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14">
              <path d="M4 2.5v11l9-5.5z" fill="currentColor" />
            </svg>
            เล่นเลย
          </button>
        ) : null}
        {query ? (
          <>
            <button type="button" className={styles.action} onClick={() => onPlay({ title: name, query })}>
              <PlusIcon />
              เพิ่มต่อคิว
            </button>
            <button type="button" className={styles.action} onClick={() => onPlay({ title: name, query, how: "next" })}>
              เล่นถัดไป
            </button>
          </>
        ) : null}
        {page ? (
          <Link className={styles.action} href={page.href}>
            {page.label}
          </Link>
        ) : null}
        {result.type === "track" ? <LikeButton track={result.data} size={28} /> : null}
        {playsNow ? (
          <p id={noteId} className={styles.cut}>
            {guildId ? <CutNote key={guildId} guildId={guildId} /> : CUT_UNKNOWN}
          </p>
        ) : null}
      </div>
    </section>
  );
}

type TopResultData = NonNullable<SearchResponse["topResult"]>;
function cardOf(result: TopResultData): {
  name: string;
  /** What the Bot plays; an artist, or an album Spotify gave no link for, has nothing to play. */
  query?: string;
  page?: { href: string; label: string };
} {
  switch (result.type) {
    case "track":
      return { name: result.data.title, query: result.data.uri };
    case "artist":
      return {
        name: result.data.name,
        page: { href: artistHref(result.data), label: "ดูศิลปิน" },
      };
    case "album":
      return {
        name: result.data.name,
        query: result.data.spotifyUrl,
        page: { href: `/album/${result.data.id}`, label: "ดูอัลบั้ม" },
      };
  }
}

/**
 * Catalog search (#105, spec #57, #85, #90): a source tab, a debounced query (250 ms), the best
 * match as a card (#190), then the other songs, artists and albums. A pasted link plays as one item.
 */
export function CatalogSearch({
  onPlay,
  guildId,
  idle,
  fieldLast,
}: {
  onPlay: (item: PlayTarget) => void;
  /** Where a song would go, when that is known. */
  guildId?: string;
  /** Shown until something is typed. */
  idle?: ReactNode;
  /** The field stays at the bottom of the box this scrolls in, near the thumb (#198). It is still first to read. */
  fieldLast?: boolean;
}) {
  const sources = useSources();
  // #157: without Spotify the Spotify tabs say "coming soon" and search opens on YouTube Music.
  const spotifyOff = sources?.spotify === false;
  const [picked, setPicked] = useState<SearchSource | null>(null);
  const source: SearchSource = picked ?? (spotifyOff ? "youtubemusic" : "spotify-api");
  const soon = (s: SearchSource) => spotifyOff && (s === "spotify" || s === "spotify-api");
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<SearchResponse | null | "failed">(null);
  const [searching, setSearching] = useState(false);
  // Bumped by "ลองอีกครั้ง": runs the same search again.
  const [attempt, setAttempt] = useState(0);

  // An older search is aborted, so its answer, however late, never replaces a newer one's (#190).
  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` exists only to run this again
  useEffect(() => {
    const text = query.trim();
    if (!text || isLink(text)) {
      setResult(null);
      setSearching(false);
      return;
    }
    const abort = new AbortController();
    setSearching(true);
    const timer = setTimeout(() => {
      void searchCatalog(text, source, abort.signal).then((found) => {
        if (abort.signal.aborted) return;
        setResult(found ?? "failed");
        setSearching(false);
      });
    }, 250);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [query, source, attempt]);

  const text = query.trim();
  // Results stay up while the next search runs; with none to keep, the wait takes their place.
  const found = result !== null && result !== "failed" && !isEmpty(result) ? result : null;

  return (
    <div className={styles.search} data-field-last={fieldLast || undefined}>
      <div className={styles.field}>
        <input
          type="search"
          className={styles.input}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="ชื่อเพลง ศิลปิน หรือวางลิงก์"
          aria-label="ค้นหาเพลง ศิลปิน หรืออัลบั้ม"
        />
        {searching && found ? (
          <span className={styles.orb}>
            <Thinking label="กำลังค้นหา" />
          </span>
        ) : null}
      </div>
      <div role="tablist" aria-label="แหล่งเพลง" className={`${pill.tabs} ${styles.sources}`}>
        {SOURCES.map((s) => (
          <button
            key={s.value}
            type="button"
            role="tab"
            aria-selected={source === s.value}
            className={pill.tab}
            disabled={soon(s.value)}
            onClick={() => setPicked(s.value)}
            title={s.hint}
          >
            {s.label}
            {soon(s.value) ? <span className={styles.soon}> · เร็ว ๆ นี้</span> : null}
          </button>
        ))}
      </div>

      {isLink(text) && isSoundCloudLink(text) && sources?.soundcloud !== true ? (
        <p role="status" className={styles.note}>
          SoundCloud รองรับเร็ว ๆ นี้
        </p>
      ) : isLink(text) && spotifyOff && isSpotifyCollectionLink(text) ? (
        <p role="status" className={styles.note}>
          Spotify รองรับเร็ว ๆ นี้ ตอนนี้วางลิงก์เพลงเดี่ยวของ Spotify ได้
        </p>
      ) : isLink(text) ? (
        <button type="button" className={styles.primary} onClick={() => onPlay({ title: text, query: text })}>
          {isPlaylistLink(text) ? "เล่น Playlist นี้" : "เล่นลิงก์นี้"}
        </button>
      ) : found ? (
        <Results result={found} guildId={guildId} onPlay={onPlay} />
      ) : searching ? (
        <div className={styles.wait}>
          <Thinking label="กำลังค้นหา" size={64} />
          <p className={styles.note} aria-hidden="true">
            กำลังค้นหา
          </p>
        </div>
      ) : result === "failed" ? (
        <LoadError onRetry={() => setAttempt((n) => n + 1)}>ค้นหาไม่สำเร็จ</LoadError>
      ) : result ? (
        <p role="status" className={styles.none}>
          ไม่พบ “{result.query}” ลองคำอื่น หรือเปลี่ยนแหล่งเพลงด้านบน
        </p>
      ) : null}
      {/* Hidden, not removed: clearing the search shows it as it was, with nothing fetched again. */}
      {idle ? <div hidden={text !== ""}>{idle}</div> : null}
    </div>
  );
}

const isEmpty = (r: SearchResponse) => r.tracks.length === 0 && r.artists.length === 0 && r.albums.length === 0;

function Results({
  result,
  guildId,
  onPlay,
}: {
  result: SearchResponse;
  guildId?: string;
  onPlay: (item: PlayTarget) => void;
}) {
  // The card is that song: it is not listed a second time below it.
  const best = result.topResult?.type === "track" ? result.topResult.data : null;
  // Its own: the phone's player may have a search over the one on the page (#198).
  const id = useId();
  const songs = result.tracks.filter((t) => t.id !== best?.id || t.uri !== best.uri);
  return (
    <>
      {result.topResult ? <TopResult result={result.topResult} guildId={guildId} onPlay={onPlay} /> : null}
      {songs.length > 0 ? (
        <section aria-labelledby={`${id}-songs`}>
          <h2 id={`${id}-songs`} className={styles.heading}>
            {best ? "เพลงอื่นที่เจอ" : "เพลง"}
          </h2>
          <ol className={styles.list}>
            {songs.map((t) => (
              <SongRow key={`${t.id}-${t.uri}`} track={t} onPlay={onPlay} />
            ))}
          </ol>
        </section>
      ) : null}
      {result.artists.length > 0 ? (
        <section aria-labelledby={`${id}-artists`}>
          <h2 id={`${id}-artists`} className={styles.heading}>
            ศิลปิน
          </h2>
          <ul className={styles.cards}>
            {result.artists.map((a) => (
              <li key={a.id}>
                <CardLink href={artistHref(a)} image={a.imageUrl} name={a.name} round />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {result.albums.length > 0 ? (
        <section aria-labelledby={`${id}-albums`}>
          <h2 id={`${id}-albums`} className={styles.heading}>
            อัลบั้ม
          </h2>
          <ul className={styles.cards}>
            {result.albums.map((a: SearchAlbum) => (
              <li key={a.id}>
                <CardLink href={`/album/${a.id}`} image={a.imageUrl} name={a.name} sub={a.artistName} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

export function CardLink({
  href,
  image,
  name,
  sub,
  round = false,
}: {
  href: string;
  image?: string | null;
  name: string;
  sub?: string;
  round?: boolean;
}) {
  return (
    <Link href={href} className={styles.card}>
      {image ? (
        // biome-ignore lint/performance/noImgElement: artist/album cover from Spotify/YouTube CDNs
        <img
          className={round ? styles.round : styles.square}
          src={image}
          alt=""
          width={120}
          height={120}
          loading="lazy"
        />
      ) : (
        <span className={round ? styles.round : styles.square} aria-hidden="true">
          {Array.from(name)[0] ?? "♪"}
        </span>
      )}
      <span className={styles.cardName}>{name}</span>
      {sub ? <span className={styles.sub}>{sub}</span> : null}
    </Link>
  );
}
