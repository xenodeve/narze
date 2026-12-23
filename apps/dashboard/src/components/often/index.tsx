"use client";

import type { TopSong } from "@narze/shared";
import { useEffect, useId, useState } from "react";
import { PickRow } from "@/components/pick-row";
import type { PlayTarget } from "@/components/select-server";
import { SkeletonRows } from "@/components/skeleton";
import { addSong } from "@/lib/add-song";
import { topPlayed } from "@/lib/history";

/** The songs a Guild plays most; null until they are known. */
export function useOften(guildId: string, limit: number): TopSong[] | null {
  const [songs, setSongs] = useState<TopSong[] | null>(null);
  useEffect(() => {
    let live = true;
    setSongs(null);
    void topPlayed({ guildId }, limit).then((found) => live && setSongs(found ?? []));
    return () => {
      live = false;
    };
  }, [guildId, limit]);
  return songs;
}

/** The songs a Guild plays most, to start from; nothing where it has played none yet. */
export function Often({ guildId, limit = 4, onPlay }: { guildId: string; limit?: number; onPlay?: OnPlay }) {
  return <OftenList guildId={guildId} songs={useOften(guildId, limit)} limit={limit} onPlay={onPlay} />;
}

type OnPlay = (song: PlayTarget) => unknown;

/** The same, for whoever has them already. */
export function OftenList({
  guildId,
  songs,
  limit,
  onPlay = (song) => addSong({ id: guildId }, song),
}: {
  guildId: string;
  songs: TopSong[] | null;
  limit: number;
  onPlay?: OnPlay;
}) {
  const id = useId();
  if (songs === null) {
    return (
      <div role="status" aria-busy="true" aria-label="กำลังโหลดเพลงที่ห้องนี้เล่นบ่อย">
        <SkeletonRows rows={limit} />
      </div>
    );
  }
  if (songs.length === 0) return null;
  return (
    // No box of its own: the heading and the list take the gap of whatever holds them, as in the design.
    <section aria-labelledby={id} style={{ display: "contents" }}>
      <h2 id={id} className="lead">
        ห้องนี้เล่นบ่อย
      </h2>
      <ul>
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
