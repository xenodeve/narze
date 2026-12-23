"use client";

import type { TopSong } from "@narze/shared";
import { useEffect, useId, useState } from "react";
import { PickRow } from "@/components/pick-row";
import { SkeletonRows } from "@/components/skeleton";
import { addSong } from "@/lib/add-song";
import { topPlayed } from "@/lib/history";

const SHOWN = 4;

/** The songs a Guild plays most, to start from; nothing where it has played none yet. Mount it per Guild. */
export function Often({ guildId }: { guildId: string }) {
  const id = useId();
  const [songs, setSongs] = useState<TopSong[] | null>(null);
  useEffect(() => {
    let live = true;
    void topPlayed({ guildId }, SHOWN).then((found) => live && setSongs(found ?? []));
    return () => {
      live = false;
    };
  }, [guildId]);
  if (songs === null) {
    return (
      <div role="status" aria-busy="true" aria-label="กำลังโหลดเพลงที่ห้องนี้เล่นบ่อย">
        <SkeletonRows rows={SHOWN} />
      </div>
    );
  }
  if (songs.length === 0) return null;
  return (
    <>
      <h3 id={id} className="lead">
        ห้องนี้เล่นบ่อย
      </h3>
      <ul className="rows" aria-labelledby={id}>
        {songs.map((s) => (
          <PickRow
            // One row per title and artist.
            key={`${s.title}\n${s.artist}`}
            guildId={guildId}
            song={{ title: s.title, uri: s.uri, artist: s.artist, artwork: s.thumbnail, durationMs: s.durationMs }}
            onPlay={(song) => addSong({ id: guildId }, song)}
          />
        ))}
      </ul>
    </>
  );
}
