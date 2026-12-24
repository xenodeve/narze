"use client";

import { PlayIcon } from "@hugeicons/core-free-icons";
import type { SearchTrack } from "@narze/shared";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { ChartPanel } from "@/components/charts";
import { Icon } from "@/components/icon";
import { LikeButton } from "@/components/like-button";
import { LoadError } from "@/components/load-error";
import { artistsOf, Often, OftenList, useOften } from "@/components/often";
import { PickRow } from "@/components/pick-row";
import { type PlayTarget, SelectServer } from "@/components/select-server";
import { addSong } from "@/lib/add-song";
import { type AlbumPage, type ArtistPage, type ChannelPage, catalogPage } from "@/lib/catalog";
import { setCurrentGuild, useCurrentGuild } from "@/lib/current-guild";
import { useUserId } from "@/lib/session";
import { retryGuilds } from "@/lib/use-guilds";
import { useLocked, usePlayer } from "@/lib/use-player";
import { useWide } from "@/lib/use-wide";
import styles from "./catalog.module.css";
import { CardLink, CatalogSearch, pickOf } from "./index";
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
  return <SignedIn>{(play, guild) => <Search play={play} guildId={guild?.id} />}</SignedIn>;
}

/** How many of the songs played often are offered before anything is typed. */
const OFTEN = 6;

function Search({ play, guildId }: { play: Play; guildId?: string }) {
  const wide = useWide();
  const userId = useUserId();
  const player = usePlayer(guildId ?? "", userId);
  const current = useCurrentGuild(userId);
  const often = useOften(guildId, OFTEN);
  const ready = player.status === "ready" ? player : null;
  return (
    <>
      {/* A wide screen has the room to say what the search is for right now. */}
      <h1 className="ptitle">
        {!wide || !guildId ? "ค้นหา" : ready && !ready.state?.current ? "เปิดเพลงแรกให้ห้องนี้" : "เพลงต่อไปเอาอะไรดี"}
      </h1>
      <CatalogSearch
        onPlay={play}
        guildId={guildId}
        top
        // A user who may only watch can search, but did not come to add a song.
        autoFocus={wide && (ready ? ready.permission.canControl : current.status === "ready" && !current.guild)}
        tips={wide ? artistsOf(often) : undefined}
        idle={
          // This server's songs first, then the user's own, then the charts (#185).
          <>
            <OftenList guildId={guildId} songs={often} limit={OFTEN} onPlay={play} />
            <Often mine guildId={guildId} limit={OFTEN} onPlay={play} />
            <ChartPanel guildId={guildId} onPlay={play} />
          </>
        }
      />
    </>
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
    <p role="alert" className="empty">
      ไม่พบหน้านี้
    </p>
  );
}

type Play = (target: PlayTarget) => void;

/** The songs of a page, each with a heart: these pages are where a song is liked before it plays. */
function Tracks({ tracks, guildId, play }: { tracks: SearchTrack[]; guildId?: string; play: Play }) {
  return (
    <ol>
      {tracks.map((t) => (
        <PickRow key={`${t.id}-${t.uri}`} guildId={guildId} song={pickOf(t)} onPlay={play}>
          <LikeButton track={t} />
        </PickRow>
      ))}
    </ol>
  );
}

const count = (n: number | undefined, unit: string) =>
  n === undefined ? null : `${new Intl.NumberFormat("th-TH").format(n)} ${unit}`;

/** Spec #60: the artist, its top tracks in TH, its albums and singles. */
export function ArtistView({ id }: { id: string }) {
  return <SignedIn>{(play, guild) => <ArtistBody id={id} play={play} guildId={guild?.id} />}</SignedIn>;
}
function ArtistBody({ id, play, guildId }: { id: string; play: Play; guildId?: string }) {
  const page = useCatalog("artist", id);
  if (page === null || page === "missing" || page === "failed") return <Pending page={page} />;
  return (
    <div className="enter">
      <h1 className={`ptitle ${styles.name}`}>{page.artist.name}</h1>
      <p className="sub">{count(page.artist.followers, "ผู้ติดตาม")}</p>
      <h2 className="lead">เพลงยอดนิยม</h2>
      <Tracks tracks={page.topTracks} guildId={guildId} play={play} />
      <h2 className="lead">อัลบั้มและซิงเกิล</h2>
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
  return <SignedIn>{(play, guild) => <AlbumBody id={id} play={play} guildId={guild?.id} />}</SignedIn>;
}
function AlbumBody({ id, play, guildId }: { id: string; play: Play; guildId?: string }) {
  const page = useCatalog("album", id);
  const locked = useLocked(guildId ?? "");
  if (page === null || page === "missing" || page === "failed") return <Pending page={page} />;
  const { album, tracks } = page;
  return (
    <div className="enter">
      <h1 className={`ptitle ${styles.name}`}>{album.name}</h1>
      <p className="sub">
        {album.artistName}
        {album.releaseDate ? ` ${album.releaseDate.slice(0, 4)}` : ""}
      </p>
      {album.spotifyUrl && !locked ? (
        <button
          type="button"
          className={`btn ink ${styles.whole}`}
          onClick={() => play({ title: album.name, query: album.spotifyUrl ?? "" })}
        >
          <Icon icon={PlayIcon} fill />
          เล่นทั้งอัลบั้ม
        </button>
      ) : null}
      <Tracks tracks={tracks} guildId={guildId} play={play} />
    </div>
  );
}

/** Spec #60: a YouTube channel and its `official` tracks. */
export function ChannelView({ id }: { id: string }) {
  return <SignedIn>{(play, guild) => <ChannelBody id={id} play={play} guildId={guild?.id} />}</SignedIn>;
}
function ChannelBody({ id, play, guildId }: { id: string; play: Play; guildId?: string }) {
  const page = useCatalog("channel", id);
  if (page === null || page === "missing" || page === "failed") return <Pending page={page} />;
  return (
    <div className="enter">
      <h1 className={`ptitle ${styles.name}`}>{page.channel.name}</h1>
      <p className="sub">{count(page.channel.subscribers, "ผู้ติดตาม")}</p>
      {page.channel.description ? <p className={styles.about}>{page.channel.description}</p> : null}
      <Tracks tracks={page.tracks} guildId={guildId} play={play} />
    </div>
  );
}
