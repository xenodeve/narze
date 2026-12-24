"use client";

import { PlayIcon, PlusSignIcon } from "@hugeicons/core-free-icons";
import type { SearchAlbum, SearchArtist, SearchResponse, SearchSource, SearchTrack } from "@narze/shared";
import Link from "next/link";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { LockReason } from "@/components/controls/parts";
import { Cover } from "@/components/cover";
import { Icon } from "@/components/icon";
import { LoadError } from "@/components/load-error";
import { PickRow, type PickSong, useSongPlace } from "@/components/pick-row";
import { SearchField } from "@/components/search-field";
import type { PlayTarget } from "@/components/select-server";
import { Tabs } from "@/components/tabs";
import { VoiceControl } from "@/components/voice";
import { useSources } from "@/lib/catalog";
import { formatTime, initial } from "@/lib/format";
import { useUserId } from "@/lib/session";
import { isLink, useCatalogSearch } from "@/lib/use-catalog-search";
import { useFade } from "@/lib/use-fade";
import { useFocusHandover } from "@/lib/use-focus-handover";
import { useLocked, usePlayer } from "@/lib/use-player";
import styles from "./catalog.module.css";
import { LinkPlay } from "./link-play";
import { Thinking } from "./thinking";

/** Each source says in plain words what it searches (#176): no internal names like "Lavalink". */
const SOURCES: Array<{ value: SearchSource; label: string; hint: string }> = [
  { value: "spotify-api", label: "Spotify", hint: "ค้นจาก Spotify โดยตรง ได้ทั้งเพลง ศิลปิน และอัลบั้ม" },
  { value: "spotify", label: "Spotify ผ่านบอท", hint: "ค้นเพลงจาก Spotify ผ่านบอท แล้วเล่นจากแหล่งที่บอทหาเจอ" },
  { value: "youtube", label: "YouTube", hint: "ค้นทุกคลิปบน YouTube" },
  { value: "youtubemusic", label: "YouTube Music", hint: "ค้นเพลงบน YouTube Music" },
];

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
  result: found,
  guildId,
  onPlay,
}: {
  /** Null for one nobody sees, which only takes the room. */
  result: TopResultData | null;
  guildId: string;
  onPlay: (item: PlayTarget) => void;
}) {
  const id = useId();
  const ghost = found === null;
  const result = found ?? NO_SONG;
  const { name, query, page } = cardOf(result);
  const song = result.type === "track" ? result.data : null;
  const place = useSongPlace(guildId, { title: name, uri: query ?? "", artist: song?.artist ?? "" });
  const playsNow = song !== null && !place.playing;
  const where =
    result.type === "artist"
      ? "ศิลปิน"
      : result.type === "album"
        ? "อัลบั้ม"
        : place.playing
          ? "กำลังเล่นอยู่ตอนนี้"
          : place.place > 0
            ? `อยู่ในคิว ลำดับที่ ${place.place}`
            : place.ready
              ? "ยังไม่อยู่ในคิว"
              : null;
  // Not the number: a place that counts down is not news.
  const line = useFade<HTMLParagraphElement>(place.place > 0 || where);
  return (
    <section
      className={`${styles.tophit} rise`}
      {...(ghost ? { inert: true } : { "data-testid": "top-result", "aria-label": "ผลที่ตรงที่สุด" })}
    >
      {song && !ghost ? (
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
        <p ref={line} className="by">
          {where}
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
const NO_SONG: TopResultData = {
  type: "track",
  data: { id: "", title: "\u00a0", artist: "\u00a0", uri: "none", duration: 0, thumbnail: null },
  score: 0,
};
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

/** Words to search for with one press, in place of typing them. */
function Tips({ words, onPick }: { words: string[]; onPick: (word: string) => void }) {
  const root = useRef<HTMLDivElement>(null);
  // The row leaves with the press: what is typed next goes in the field.
  useFocusHandover(root, (leaving) => leaving.parentElement?.querySelector("input"));
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset cannot be a flex row in every browser we support
    <div ref={root} className={`tabs ${styles.tips}`} role="group" aria-label="ลองค้น">
      {words.map((word) => (
        <button key={word} type="button" onClick={() => onPick(word)}>
          <span>{word}</span>
        </button>
      ))}
    </div>
  );
}

/** How far a side that has more sources fades out, as in the style sheet. */
const FADE = 28;

/** The choice of source, at the end of the heading over the songs: it moves nothing below it (#207). */
function SongsHead({
  id,
  title,
  songs,
  source,
  sources,
  onPick,
}: {
  id: string;
  title: string;
  /** Without songs the title only keeps its room, so the sources stay where they are. */
  songs: boolean;
  source: SearchSource;
  sources: typeof SOURCES;
  onPick: (source: SearchSource) => void;
}) {
  const words = useFade<HTMLHeadingElement>(songs);
  const root = useRef<HTMLDivElement>(null);
  /** The sides where the sources go on, out of sight. */
  const [more, setMore] = useState("");
  const look = (tabs: Element) => {
    const after = tabs.scrollWidth - tabs.clientWidth - tabs.scrollLeft;
    setMore([tabs.scrollLeft > 1 ? "start" : "", after > 1 ? "end" : ""].join(" ").trim());
  };
  // Where they do not all fit, the chosen one is among those in sight.
  // biome-ignore lint/correctness/useExhaustiveDependencies: observed again, and so called, for another source
  useEffect(() => {
    const tabs = root.current?.querySelector('[role="tablist"]');
    if (!tabs) return;
    const room = new ResizeObserver(() => {
      const [box, tab] = [tabs, tabs.querySelector('[aria-selected="true"]') ?? tabs].map((el) =>
        el.getBoundingClientRect(),
      ) as [DOMRect, DOMRect];
      if (tab.left < box.left + FADE) tabs.scrollLeft -= box.left + FADE - tab.left;
      else if (tab.right > box.right - FADE) tabs.scrollLeft += tab.right - box.right + FADE;
      look(tabs);
    });
    room.observe(tabs);
    return () => room.disconnect();
  }, [source]);
  return (
    <div
      ref={root}
      className={`leadrow ${styles.sources}`}
      data-more={more || undefined}
      onScrollCapture={(e) => look(e.target as Element)}
    >
      <h2 ref={words} id={id} className="lead" data-empty={!songs || undefined}>
        {title}
      </h2>
      <Tabs
        label="แหล่งเพลง"
        value={source}
        onChange={onPick}
        items={sources.map((s) => ({ value: s.value, title: s.hint, label: s.label }))}
      />
    </div>
  );
}

/**
 * Catalog search (#105, spec #57, #85, #90): a debounced query (250 ms), then the songs, artists and
 * albums it finds, with the choice of source. A pasted link plays as one item.
 */
export function CatalogSearch({
  onPlay,
  guildId,
  tips = [],
  idle,
  foot,
  top = false,
  autoFocus,
}: {
  onPlay: (item: PlayTarget) => void;
  /** Where a song would go, when that is known. */
  guildId?: string;
  /** Words to try, under the field until something is typed. A user who may only watch gets none. */
  tips?: string[];
  /** Shown until something is typed. */
  idle?: ReactNode;
  /**
   * With it, the field stays at the bottom of the box this scrolls in, near the thumb (#198), under what
   * this gives. The field is still first to read.
   */
  foot?: (search: (text: string) => void, typed: boolean) => ReactNode;
  /** It is what the page is for: the best match is a card (#190), and a user who may only watch is told why. */
  top?: boolean;
  autoFocus?: boolean;
}) {
  const player = usePlayer(guildId ?? "", useUserId());
  const permission = player.status === "ready" ? player.permission : null;
  const locked = useLocked(guildId ?? "");
  const sources = useSources();
  // #157: without Spotify its two sources are left out, and search opens on YouTube Music.
  const spotifyOff = sources?.spotify === false;
  const [picked, setPicked] = useState<SearchSource | null>(null);
  const source: SearchSource = picked ?? (spotifyOff ? "youtubemusic" : "spotify-api");
  const [query, setQuery] = useState("");
  const { found, none, failed, searching, retry } = useCatalogSearch(query, source);

  const text = query.trim();
  const link = isLink(text);
  const best = (top && found?.topResult) || null;
  // The card is that song: it is not listed a second time below it.
  const songs = found?.tracks.filter((t) => best?.type !== "track" || t.id !== best.data.id || t.uri !== best.data.uri);
  // Its own: the phone's player may have a search over the one on the page (#198).
  const id = useId();
  /** What is said while there are no results. */
  const instead = none ? (
    <p role="status" className="empty">
      ไม่พบ “{none.query}” ลองคำอื่น หรือเปลี่ยนแหล่งเพลง{top ? "ด้านล่าง" : "ด้านบน"}
    </p>
  ) : failed ? (
    <LoadError onRetry={retry}>ค้นหาไม่สำเร็จ</LoadError>
  ) : null;
  const meanwhile =
    found || !text || link ? null : searching || !instead ? (
      <div className={styles.wait}>
        <Thinking label="กำลังค้นหา" size={64} />
        <p className="by" aria-hidden="true">
          กำลังค้นหา
        </p>
      </div>
    ) : (
      instead
    );

  return (
    <div className={styles.search} data-top={top || undefined} data-field-last={foot ? "" : undefined}>
      <div className={styles.field}>
        {foot?.(setQuery, text !== "")}
        <SearchField
          value={query}
          onChange={setQuery}
          label="ค้นหาเพลง ศิลปิน หรืออัลบั้ม"
          placeholder={foot ? "อยากฟังอะไร" : "ค้นหาเพลงหรือวางลิงก์"}
          autoFocus={autoFocus}
        >
          {searching && found ? (
            <span className={styles.again}>
              <Thinking label="กำลังค้นหา" />
            </span>
          ) : null}
          {guildId ? <VoiceControl key={guildId} guildId={guildId} /> : null}
        </SearchField>
      </div>
      {!text && tips.length > 0 && permission?.canControl ? <Tips words={tips} onPick={setQuery} /> : null}
      {top && locked && permission ? <LockReason permission={permission} /> : null}

      {link ? <LinkPlay link={text} locked={locked} onPlay={onPlay} /> : null}
      {best ? (
        <TopHit result={best} guildId={guildId ?? ""} onPlay={onPlay} />
      ) : top && meanwhile ? (
        // Where the best match will be, and as tall as it is for a song in this room: what is under it stays (#207).
        <div className={styles.slot}>
          <TopHit result={null} guildId={guildId ?? ""} onPlay={onPlay} />
          {meanwhile}
        </div>
      ) : null}
      {text && !link ? (
        <SongsHead
          id={id}
          title={top && (!best || best.type === "track") ? "เพลงอื่นที่เจอ" : "เพลง"}
          songs={Boolean(songs?.length)}
          source={source}
          sources={SOURCES.filter((s) => !spotifyOff || !s.value.startsWith("spotify"))}
          onPick={setPicked}
        />
      ) : null}
      {found ? (
        <Results result={found} songs={songs ?? []} songsId={id} guildId={guildId ?? ""} onPlay={onPlay} />
      ) : top ? null : (
        meanwhile
      )}
      {/* Hidden, not removed: clearing the search shows it as it was, with nothing fetched again. */}
      {idle ? (
        <div className={styles.idle} hidden={text !== ""}>
          {idle}
        </div>
      ) : null}
    </div>
  );
}

function Results({
  result,
  songs,
  songsId,
  guildId,
  onPlay,
}: {
  result: SearchResponse;
  songs: SearchTrack[];
  songsId: string;
  guildId: string;
  onPlay: (item: PlayTarget) => void;
}) {
  const id = useId();
  return (
    <>
      {songs.length > 0 ? (
        <ol className="enter" aria-labelledby={songsId}>
          {songs.map((t) => (
            <PickRow key={`${t.id}-${t.uri}`} guildId={guildId} song={pickOf(t)} onPlay={onPlay} />
          ))}
        </ol>
      ) : null}
      {result.artists.length > 0 ? (
        <section className="enter" aria-labelledby={`${id}-artists`}>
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
        <section className="enter" aria-labelledby={`${id}-albums`}>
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
