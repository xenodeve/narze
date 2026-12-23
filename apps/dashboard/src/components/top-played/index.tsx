"use client";

import type { TopSong } from "@narze/shared";
import { useEffect, useId, useState } from "react";
import { PickRow } from "@/components/pick-row";
import type { PlayTarget } from "@/components/select-server";
import { topPlayed } from "@/lib/history";

/** Shown per list. */
const SHOWN = 6;

/**
 * The songs played most (spec #84), in `guildId` or by the user themself; nothing while there are none.
 * Search offers both before anything is typed (#185).
 */
export function TopPlayed({
  title,
  guildId,
  mine = false,
  max = SHOWN,
  onPlay,
}: {
  title: string;
  /** Where a song would go, and whose songs these are unless they are `mine`. */
  guildId?: string;
  mine?: boolean;
  max?: number;
  onPlay: (target: PlayTarget) => unknown;
}) {
  const id = useId();
  const [rows, setRows] = useState<TopSong[]>([]);
  const of = mine ? "" : guildId;
  useEffect(() => {
    setRows([]);
    if (of === undefined) return;
    let current = true;
    void topPlayed(of ? { guildId: of } : { me: true }, max).then((found) => current && setRows(found ?? []));
    return () => {
      current = false;
    };
  }, [of, max]);
  if (rows.length === 0) return null;
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="lead">
        {title}
      </h2>
      <ol>
        {rows.map((row) => (
          <PickRow
            // One row per title and artist.
            key={`${row.title}\n${row.artist}`}
            guildId={guildId}
            song={{ ...row, artwork: row.thumbnail }}
            onPlay={onPlay}
            testId="top-played"
          />
        ))}
      </ol>
    </section>
  );
}
