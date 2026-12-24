"use client";

import type { TopSong } from "@narze/shared";
import { useEffect, useId, useState } from "react";
import { PickRow } from "@/components/pick-row";
import type { PlayTarget } from "@/components/select-server";
import { SkeletonRows } from "@/components/skeleton";
import { addSong } from "@/lib/add-song";
import { topPlayed } from "@/lib/history";

interface OftenProps {
  /** Where a song would go, and whose songs these are unless they are `mine`. */
  guildId: string | undefined;
  /** The user's own, from every server. */
  mine?: boolean;
  limit?: number;
  /** Adds to that server's Queue when left out. */
  onPlay?: (song: PlayTarget) => unknown;
}

/** The songs a Guild plays most, or the user when `guildId` is null; null until they are known. */
export function useOften(guildId: string | null | undefined, limit: number): TopSong[] | null {
  const [songs, setSongs] = useState<TopSong[] | null>(null);
  useEffect(() => {
    if (guildId === undefined) return setSongs([]);
    let live = true;
    setSongs(null);
    void topPlayed(guildId === null ? { me: true } : { guildId }, limit).then((found) => live && setSongs(found ?? []));
    return () => {
      live = false;
    };
  }, [guildId, limit]);
  return songs;
}

/** Their artists, as words to try in a search: as many as one line has room for. */
export const artistsOf = (songs: TopSong[] | null) =>
  [...new Set(songs?.map((s) => s.artist).filter(Boolean))].slice(0, 4);

/** The songs played most (spec #84), to start from; nothing where there are none yet. */
export function Often({ limit = 4, ...props }: OftenProps) {
  return <OftenList {...props} limit={limit} songs={useOften(props.mine ? null : props.guildId, limit)} />;
}

/** The same, for whoever has them already. */
export function OftenList({
  guildId,
  mine = false,
  songs,
  limit,
  onPlay = (song) => (guildId ? addSong({ id: guildId }, song) : undefined),
}: OftenProps & { songs: TopSong[] | null; limit: number }) {
  const id = useId();
  if (songs === null) {
    return (
      <div role="status" aria-busy="true" aria-label={mine ? "กำลังโหลดเพลงที่คุณเล่นบ่อย" : "กำลังโหลดเพลงที่ห้องนี้เล่นบ่อย"}>
        <SkeletonRows rows={limit} />
      </div>
    );
  }
  if (songs.length === 0) return null;
  return (
    // No box of its own: the heading and the list take the gap of whatever holds them, as in the design.
    <section aria-labelledby={id} style={{ display: "contents" }}>
      <h2 id={id} className="lead enter">
        {mine ? "เพลงที่คุณเล่นบ่อย" : "ห้องนี้เล่นบ่อย"}
      </h2>
      <ul className="enter">
        {songs.map((s) => (
          <PickRow
            // One row per title and artist.
            key={`${s.title}\n${s.artist}`}
            guildId={guildId}
            song={{ title: s.title, uri: s.uri, artist: s.artist, artwork: s.thumbnail, durationMs: s.durationMs }}
            onPlay={onPlay}
            testId="top-played"
          />
        ))}
      </ul>
    </section>
  );
}
