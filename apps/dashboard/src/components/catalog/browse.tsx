"use client";

import type { SearchTrack } from "@narze/shared";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { LoadError } from "@/components/load-error";
import { type PlayTarget, SelectServer } from "@/components/select-server";
import { addSong } from "@/lib/add-song";
import { type AlbumPage, type ArtistPage, type ChannelPage, catalogPage } from "@/lib/catalog";
import { setCurrentGuild, useCurrentGuild } from "@/lib/current-guild";
import { useUserId } from "@/lib/session";
import { retryGuilds } from "@/lib/use-guilds";
import styles from "./browse.module.css";
import { CardLink, CatalogSearch, SongRow } from "./index";
import { Suggestions } from "./suggestions";
import { Thinking } from "./thinking";

/**
 * Browse and Library pages need a signed-in user: the catalog, the Library and the play permissions
 * are per user. Children get `play`, which adds to the Current Guild (#186). Without one it asks
 * for a server once, then adds. They get that server too.
 */
export function SignedIn({
  children,
}: {
  children: (play: (target: PlayTarget) => void, guild: { id: string; name: string } | null) => ReactNode;
}) {
  const userId = useUserId();
  const current = useCurrentGuild(userId);
  const guild = current.status === "ready" ? current.guild : null;
  /** What waits for a server: for the list to load, or for the user to pick one. */
  const [waiting, setWaiting] = useState<PlayTarget | null>(null);
  const stopWaiting = useCallback(() => setWaiting(null), []);
  // Pressed before the servers were known: it goes on by itself once they are.
  useEffect(() => {
    if (!waiting || !guild) return;
    setWaiting(null);
    void addSong(guild, waiting);
  }, [waiting, guild]);
  if (!userId) return null;
  return (
    <>
      {children((target) => (guild ? void addSong(guild, target) : setWaiting(target)), guild)}
      <SelectServer
        open={waiting !== null && !guild && current.status !== "loading"}
        adding={waiting?.title ?? ""}
        onPick={(picked) => {
          const target = waiting;
          setWaiting(null);
          setCurrentGuild(picked.id);
          // The list that failed is needed to know this server again on the next press.
          if (current.status === "failed") retryGuilds(userId);
          if (target) void addSong(picked, target);
        }}
        onClose={stopWaiting}
      />
    </>
  );
}

export function SearchPage() {
  return (
    <SignedIn>
      {(play, guild) => (
        <div className={styles.page}>
          <h1 className={styles.title}>ค้นหา</h1>
          {/* It says what "play now" would cut in that server (#191). */}
          <CatalogSearch onPlay={play} guildId={guild?.id} idle={<Suggestions guild={guild} play={play} />} />
        </div>
      )}
    </SignedIn>
  );
}

/** Loads one catalog page; the states every browse page shares. */
type Pages = { artist: ArtistPage; album: AlbumPage; channel: ChannelPage };
function useCatalog<K extends keyof Pages>(kind: K, id: string) {
  const [page, setPage] = useState<Pages[K] | "missing" | "failed" | null>(null);
  useEffect(() => {
    let live = true;
    void catalogPage(kind, id).then((found) => {
      if (live) setPage(found ?? "failed");
    });
    return () => {
      live = false;
    };
  }, [kind, id]);
  return page;
}

function Pending({ page }: { page: "missing" | "failed" | null }) {
  // DESIGN.md: an in-flight remote step shows the ThinkingOrb, never a spinner or a bare shimmer.
  if (page === null) return <Thinking label="กำลังโหลด" />;
  if (page === "failed") return <LoadError>โหลดไม่สำเร็จ</LoadError>;
  return (
    <p role="alert" className={styles.note}>
      ไม่พบหน้านี้
    </p>
  );
}

function Tracks({ tracks, play }: { tracks: SearchTrack[]; play: (t: PlayTarget) => void }) {
  return (
    <ol className={styles.list}>
      {tracks.map((t) => (
        <SongRow key={`${t.id}-${t.uri}`} track={t} onPlay={play} />
      ))}
    </ol>
  );
}

const count = (n: number | undefined, unit: string) =>
  n === undefined ? null : `${new Intl.NumberFormat("th-TH").format(n)} ${unit}`;

/** Spec #60: the artist, its top tracks in TH, its albums and singles. */
export function ArtistView({ id }: { id: string }) {
  return <SignedIn>{(play) => <ArtistBody id={id} play={play} />}</SignedIn>;
}
function ArtistBody({ id, play }: { id: string; play: (t: PlayTarget) => void }) {
  const page = useCatalog("artist", id);
  if (page === null || page === "missing" || page === "failed") return <Pending page={page} />;
  return (
    <div className={styles.page}>
      <header className={styles.hero}>
        <h1 className={styles.title}>{page.artist.name}</h1>
        <p className={styles.note}>{count(page.artist.followers, "ผู้ติดตาม")}</p>
      </header>
      <h2 className={styles.heading}>เพลงยอดนิยม</h2>
      <Tracks tracks={page.topTracks} play={play} />
      <h2 className={styles.heading}>อัลบั้มและซิงเกิล</h2>
      <ul className={styles.cards}>
        {page.albums.map((a) => (
          <li key={a.id}>
            <CardLink href={`/album/${a.id}`} image={a.imageUrl} name={a.name} sub={a.releaseDate?.slice(0, 4)} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Spec #60: the album and all its tracks. */
export function AlbumView({ id }: { id: string }) {
  return <SignedIn>{(play) => <AlbumBody id={id} play={play} />}</SignedIn>;
}
function AlbumBody({ id, play }: { id: string; play: (t: PlayTarget) => void }) {
  const page = useCatalog("album", id);
  if (page === null || page === "missing" || page === "failed") return <Pending page={page} />;
  return (
    <div className={styles.page}>
      <header className={styles.hero}>
        <h1 className={styles.title}>{page.album.name}</h1>
        <p className={styles.note}>
          {page.album.artistName}
          {page.album.releaseDate ? ` · ${page.album.releaseDate.slice(0, 4)}` : ""}
        </p>
        {page.album.spotifyUrl ? (
          <button
            type="button"
            className={styles.primary}
            onClick={() => play({ title: page.album.name, query: page.album.spotifyUrl ?? "" })}
          >
            เล่นทั้งอัลบั้ม
          </button>
        ) : null}
      </header>
      <Tracks tracks={page.tracks} play={play} />
    </div>
  );
}

/** Spec #60: a YouTube channel and its `official` tracks. */
export function ChannelView({ id }: { id: string }) {
  return <SignedIn>{(play) => <ChannelBody id={id} play={play} />}</SignedIn>;
}
function ChannelBody({ id, play }: { id: string; play: (t: PlayTarget) => void }) {
  const page = useCatalog("channel", id);
  if (page === null || page === "missing" || page === "failed") return <Pending page={page} />;
  return (
    <div className={styles.page}>
      <header className={styles.hero}>
        <h1 className={styles.title}>{page.channel.name}</h1>
        <p className={styles.note}>{count(page.channel.subscribers, "ผู้ติดตาม")}</p>
        {page.channel.description ? <p className={styles.about}>{page.channel.description}</p> : null}
      </header>
      <Tracks tracks={page.tracks} play={play} />
    </div>
  );
}
