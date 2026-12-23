"use client";

import { PlayIcon, PlusSignIcon } from "@hugeicons/core-free-icons";
import type { SearchAlbum, SearchArtist, SearchResponse, SearchSource, SearchTrack } from "@narze/shared";
import Link from "next/link";
import { type ReactNode, useEffect, useId, useState } from "react";
import { LockReason } from "@/components/controls/parts";
import { Cover } from "@/components/cover";
import { Icon } from "@/components/icon";
import { LoadError } from "@/components/load-error";
import { formatTime } from "@/components/now-playing/seek";
import { PickRow, type PickSong, useSongPlace } from "@/components/pick-row";
import { SearchField } from "@/components/search-field";
import type { PlayTarget } from "@/components/select-server";
import { Tabs } from "@/components/tabs";
import { VoiceControl } from "@/components/voice";
import { isSoundCloudLink, isSpotifyCollectionLink, searchCatalog, useSources } from "@/lib/catalog";
import { initial } from "@/lib/format";
import { useUserId } from "@/lib/session";
import { usePlayer } from "@/lib/use-player";
import { useWide } from "@/lib/use-wide";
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

/** What a search found, as a row takes it. */
export const pickOf = (t: SearchTrack): PickSong => ({
  title: t.title,
  uri: t.uri,
  artist: t.artist,
  artwork: t.thumbnail,
  durationMs: t.duration,
});

/** Where an artist card goes: Spotify artists have a page, YouTube channels theirs. */
const artistHref = (a: SearchArtist) => (a.youtubeUrl ? `/channel/${a.id}` : `/artist/${a.id}`);

/** An artist's or album's picture; the first letter when there is none. */
function Art({
  className,
  image,
  name,
  size,
}: {
  className?: string;
  image?: string | null;
  name: string;
  size: number;
}) {
  return image ? (
    // biome-ignore lint/performance/noImgElement: covers from the Spotify/YouTube CDNs
    <img className={className} src={image} alt="" width={size} height={size} loading="lazy" />
  ) : (
    <span className={className} aria-hidden="true">
      {name ? initial(name) : "♪"}
    </span>
  );
}

/**
 * The best match as a card (#190), with what people came to do as real buttons. An artist has a page
 * instead; an album has one too, and goes in the Queue whole. Only a song plays now (#191): the Bot can
 * undo that for one song, not for an album.
 */
function TopHit({
  result,
  guildId,
  onPlay,
}: {
  result: TopResultData;
  guildId: string;
  onPlay: (item: PlayTarget) => void;
}) {
  const id = useId();
  const { name, query, page } = cardOf(result);
  const song = result.type === "track" ? result.data : null;
  const place = useSongPlace(guildId, { title: name, uri: query ?? "", artist: song?.artist ?? "" });
  const playsNow = song !== null && !place.playing;
  return (
    <section className={styles.tophit} data-testid="top-result" aria-label="ผลที่ตรงที่สุด">
      {song ? (
        <Cover size={208} artwork={song.thumbnail} uri={song.uri} />
      ) : (
        <Art
          size={208}
          className={result.type === "artist" ? styles.round : styles.square}
          image={result.type === "track" ? null : result.data.imageUrl}
          name={name}
        />
      )}
      <div className={styles.info}>
        <h2 className="song">{page ? <Link href={page.href}>{name}</Link> : name}</h2>
        {song ? (
          <p className="sub">
            {song.artist} <span className="num">{formatTime(song.duration)}</span>
          </p>
        ) : result.type === "album" ? (
          <p className="sub">
            {result.data.artistName}
            {result.data.releaseDate ? ` ${result.data.releaseDate.slice(0, 4)}` : ""}
          </p>
        ) : null}
        <p className="by">
          {result.type === "artist"
            ? "ศิลปิน"
            : result.type === "album"
              ? "อัลบั้ม"
              : place.playing
                ? "กำลังเล่นอยู่ตอนนี้"
                : place.place > 0
                  ? `อยู่ในคิว ลำดับที่ ${place.place}`
                  : place.ready
                    ? "ยังไม่อยู่ในคิว"
                    : null}
        </p>
        {page || !place.locked ? (
          <div className={styles.acts}>
            {query && !place.locked ? (
              <>
                {playsNow ? (
                  <button
                    type="button"
                    className="btn ink"
                    onClick={() => onPlay({ title: name, query, how: "now" })}
                    aria-describedby={place.busy ? id : undefined}
                  >
                    <Icon icon={PlayIcon} fill />
                    เล่นเลย
                  </button>
                ) : null}
                {place.busy || !song ? (
                  <button type="button" className="btn" onClick={() => onPlay({ title: name, query })}>
                    <Icon icon={PlusSignIcon} />
                    เพิ่มต่อคิว
                  </button>
                ) : null}
                {place.busy ? (
                  <button type="button" className="text" onClick={() => onPlay({ title: name, query, how: "next" })}>
                    เล่นถัดไป
                  </button>
                ) : null}
              </>
            ) : null}
            {page ? (
              <Link className="btn" href={page.href}>
                {page.label}
              </Link>
            ) : null}
          </div>
        ) : null}
        {/* Said before it is pressed (#191). Paused counts: it is cut all the same. */}
        {playsNow && place.busy && !place.locked ? (
          <p id={id} className="by">
            {place.current ? `เล่นเลย จะตัดเพลง “${place.current.title}” ที่เล่นอยู่` : "เล่นเลย จะตัดเพลงที่เล่นอยู่ ถ้ามี"}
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
 * Catalog search (#105, spec #57, #85, #90): a source tab, a debounced query (250 ms), then the songs,
 * artists and albums it finds. A pasted link plays as one item.
 */
export function CatalogSearch({
  onPlay,
  guildId,
  idle,
  fieldLast,
  top = false,
}: {
  onPlay: (item: PlayTarget) => void;
  /** Where a song would go, when that is known. */
  guildId?: string;
  /** Shown until something is typed. */
  idle?: ReactNode;
  /** The field stays at the bottom of the box this scrolls in, near the thumb (#198). It is still first to read. */
  fieldLast?: boolean;
  /** It is what the page is for: the best match is a card (#190), and a user who may only watch is told why. */
  top?: boolean;
}) {
  const wide = useWide();
  const player = usePlayer(guildId ?? "", useUserId());
  const permission = player.status === "ready" ? player.permission : null;
  const sources = useSources();
  // #157: without Spotify its two sources are left out, and search opens on YouTube Music.
  const spotifyOff = sources?.spotify === false;
  const [picked, setPicked] = useState<SearchSource | null>(null);
  const source: SearchSource = picked ?? (spotifyOff ? "youtubemusic" : "spotify-api");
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
    <div className={styles.search} data-top={top || undefined} data-field-last={fieldLast || undefined}>
      <div className={styles.field}>
        <SearchField
          value={query}
          onChange={setQuery}
          label="ค้นหาเพลง ศิลปิน หรืออัลบั้ม"
          placeholder="ค้นหาเพลงหรือวางลิงก์"
          autoFocus={top && wide}
        >
          {searching && found ? <Thinking label="กำลังค้นหา" /> : null}
          {guildId ? <VoiceControl key={guildId} guildId={guildId} /> : null}
        </SearchField>
      </div>
      <Tabs
        label="แหล่งเพลง"
        value={source}
        onChange={setPicked}
        items={SOURCES.filter((s) => !spotifyOff || !s.value.startsWith("spotify")).map((s) => ({
          value: s.value,
          title: s.hint,
          label: s.label,
        }))}
      />
      {top && permission?.canControl === false ? <LockReason permission={permission} /> : null}

      {isLink(text) && isSoundCloudLink(text) && sources?.soundcloud !== true ? (
        <p role="status" className="empty">
          SoundCloud รองรับเร็ว ๆ นี้
        </p>
      ) : isLink(text) && spotifyOff && isSpotifyCollectionLink(text) ? (
        <p role="status" className="empty">
          Spotify รองรับเร็ว ๆ นี้ ตอนนี้วางลิงก์เพลงเดี่ยวของ Spotify ได้
        </p>
      ) : isLink(text) ? (
        <button type="button" className="btn ink" onClick={() => onPlay({ title: text, query: text })}>
          {isPlaylistLink(text) ? "เล่น Playlist นี้" : "เล่นลิงก์นี้"}
        </button>
      ) : found ? (
        <Results result={found} guildId={guildId ?? ""} top={top} onPlay={onPlay} />
      ) : searching ? (
        <div className={styles.wait}>
          <Thinking label="กำลังค้นหา" size={64} />
          <p className="by" aria-hidden="true">
            กำลังค้นหา
          </p>
        </div>
      ) : result === "failed" ? (
        <LoadError onRetry={() => setAttempt((n) => n + 1)}>ค้นหาไม่สำเร็จ</LoadError>
      ) : result ? (
        <p role="status" className="empty">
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
  top,
  onPlay,
}: {
  result: SearchResponse;
  guildId: string;
  top: boolean;
  onPlay: (item: PlayTarget) => void;
}) {
  // The card is that song: it is not listed a second time below it.
  const best = top && result.topResult?.type === "track" ? result.topResult.data : null;
  // Its own: the phone's player may have a search over the one on the page (#198).
  const id = useId();
  const songs = result.tracks.filter((t) => t.id !== best?.id || t.uri !== best.uri);
  return (
    <>
      {top && result.topResult ? <TopHit result={result.topResult} guildId={guildId} onPlay={onPlay} /> : null}
      {songs.length > 0 ? (
        <section aria-labelledby={`${id}-songs`}>
          <h2 id={`${id}-songs`} className="lead">
            {best ? "เพลงอื่นที่เจอ" : "เพลง"}
          </h2>
          <ol>
            {songs.map((t) => (
              <PickRow key={`${t.id}-${t.uri}`} guildId={guildId} song={pickOf(t)} onPlay={onPlay} />
            ))}
          </ol>
        </section>
      ) : null}
      {result.artists.length > 0 ? (
        <section aria-labelledby={`${id}-artists`}>
          <h2 id={`${id}-artists`} className="lead">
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
          <h2 id={`${id}-albums`} className="lead">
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
  sub?: ReactNode;
  round?: boolean;
}) {
  return (
    <Link href={href} className={styles.card}>
      <Art className={round ? styles.round : styles.square} image={image} name={name} size={120} />
      <span className="tx">
        <b>{name}</b>
        {sub ? <small>{sub}</small> : null}
      </span>
    </Link>
  );
}
