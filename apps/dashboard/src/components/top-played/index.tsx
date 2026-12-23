"use client";

import type { TopSong } from "@narze/shared";
import { useEffect, useId, useState } from "react";
import { topPlayed } from "@/lib/history";
import styles from "./top-played.module.css";

function List({ title, rows, onPlay }: { title: string; rows: TopSong[]; onPlay: (row: TopSong) => void }) {
  const id = useId();
  if (rows.length === 0) return null;
  return (
    <section className={styles.list} aria-labelledby={id}>
      <h2 id={id} className={styles.heading}>
        {title}
      </h2>
      <ol className={styles.rows}>
        {rows.map((row) => (
          // One row per title and artist.
          <li key={`${row.title}\n${row.artist}`} className={styles.row} data-testid="top-played">
            <span className={styles.text}>
              <span className={styles.title}>{row.title}</span>
              <span className={styles.meta}>{row.artist}</span>
            </span>
            <span className={`num ${styles.meta}`}>{row.playCount} ครั้ง</span>
            <button type="button" className={styles.play} onClick={() => onPlay(row)} aria-label={`เล่น ${row.title}`}>
              ▶
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}

/**
 * Spec #84, on Search before anything is typed (#185): my top-played, and those of `guild`, the
 * Current Guild; each a click away from playing.
 */
export function TopPlayedPanel({
  guild,
  onPlay,
}: {
  guild: { id: string; name: string } | null;
  onPlay: (target: { title: string; query: string }) => void;
}) {
  const [mine, setMine] = useState<TopSong[]>([]);
  const [server, setServer] = useState<TopSong[]>([]);
  const guildId = guild?.id;
  useEffect(() => {
    void topPlayed({ me: true }).then((rows) => setMine(rows ?? []));
  }, []);
  useEffect(() => {
    setServer([]);
    if (!guildId) return;
    let current = true;
    void topPlayed({ guildId }).then((rows) => current && setServer(rows ?? []));
    return () => {
      current = false;
    };
  }, [guildId]);
  const play = (row: TopSong) => onPlay({ title: row.title, query: row.uri });
  if (mine.length === 0 && server.length === 0) return null;
  return (
    <div className={styles.panel}>
      <List title="เพลงที่คุณเล่นบ่อย" rows={mine} onPlay={play} />
      <List title={`เพลงฮิตใน ${guild?.name ?? ""}`} rows={server} onPlay={play} />
    </div>
  );
}
