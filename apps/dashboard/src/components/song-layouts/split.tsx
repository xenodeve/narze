"use client";

import { PlusSignIcon } from "@hugeicons/core-free-icons";
import { CHART_SHOWN, type Chart, type GuildSong, type PlayerState } from "@narze/shared";
import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { LockReason } from "@/components/controls/parts";
import { Cover } from "@/components/cover";
import { Finder } from "@/components/finder";
import { IconButton } from "@/components/icon";
import { LoadError } from "@/components/load-error";
import { NowPlaying } from "@/components/now-playing";
import { Often } from "@/components/often";
import { PickRow } from "@/components/pick-row";
import { QueuePanel } from "@/components/queue-panel";
import { SkeletonRows } from "@/components/skeleton";
import { addSong } from "@/lib/add-song";
import { getChart, queryOf } from "@/lib/charts";
import { thaiTime } from "@/lib/format";
import { useGuildSongs } from "@/lib/use-guild-songs";
import { usePlayer } from "@/lib/use-player";
import styles from "./layouts.module.css";

/** Split screen (#199, DESIGN.md §4): the song, its Queue and adding songs, side by side. */
export function Split({ guildId, userId }: { guildId: string; userId: string }) {
  const player = usePlayer(guildId, userId);
  // Not this user's server, or not loaded: said once, across the page.
  if (player.status === "forbidden" || player.status === "failed") {
    return (
      <div className={styles.column}>
        <NowPlaying guildId={guildId} userId={userId} layout="split" />
      </div>
    );
  }
  const ready = player.status === "ready" ? player : null;
  const locked = ready !== null && !ready.permission.canControl;
  return (
    <div className={styles.split} data-testid="split">
      <div className={styles.column}>
        <NowPlaying guildId={guildId} userId={userId} layout="split" />
      </div>
      <div className={styles.column} data-testid="split-queue">
        <h2 className="ptitle">คิว</h2>
        {ready ? (
          <>
            <QueuePanel guildId={guildId} player={ready} />
            <Past key={guildId} guildId={guildId} state={ready.state} locked={locked} />
          </>
        ) : (
          <div role="status" aria-busy="true" aria-label="กำลังโหลดคิว">
            <SkeletonRows rows={3} />
          </div>
        )}
      </div>
      <section className={styles.column} aria-labelledby="add-title">
        <h2 id="add-title" className="ptitle">
          เพิ่มเพลง
        </h2>
        <div className={styles.stack}>
          <Finder
            key={guildId}
            guildId={guildId}
            label="ค้นหาเพลงหรือวางลิงก์"
            locked={!ready || locked}
            under={ready && locked ? <LockReason permission={ready.permission} /> : null}
          >
            <Often guildId={guildId} />
          </Finder>
        </div>
        <Popular guildId={guildId} />
      </section>
    </div>
  );
}

/** The songs played before the one that plays, folded away until asked for. The rest of them are on the History page. */
function Past({ guildId, state, locked }: { guildId: string; state: PlayerState | null; locked: boolean }) {
  const playing = state?.current?.uri ?? "";
  const { songs, retry } = useGuildSongs(guildId, playing);
  if (songs === null) return null;
  if (songs === "failed") return <LoadError onRetry={retry}>โหลดเพลงที่เล่นไปแล้วไม่ได้</LoadError>;
  // The newest is saved as it starts, so it may be the one that plays.
  const past: GuildSong[] = songs.songs[0]?.uri === playing ? songs.songs.slice(1) : songs.songs;
  return (
    <details className={styles.past}>
      <summary>
        เล่นไปแล้ว {past.length}
        {songs.next ? "+" : ""} เพลง
      </summary>
      {past.length === 0 ? <p className="empty">ห้องนี้ยังไม่เคยเล่นเพลง</p> : null}
      <ul className="rows">
        {past.map((s) => (
          <li key={s.id} className="row">
            <span className="hit">
              <Cover artwork={s.thumbnail} uri={s.uri} />
              <span className="tx">
                <b>{s.title}</b>
                <small>
                  {thaiTime(s.playedAt)}
                  {s.requester ? `, ขอโดย ${s.requester.name}` : ""}
                </small>
              </span>
            </span>
            {locked ? null : (
              <IconButton
                icon={PlusSignIcon}
                line
                label={`เพิ่ม ${s.title} อีกครั้ง`}
                onClick={() => void addSong({ id: guildId }, { title: s.title, query: s.uri })}
              />
            )}
          </li>
        ))}
      </ul>
      {songs.next ? (
        <Link className="btn slim" href="/sessions">
          ดูทั้งหมดในประวัติ
        </Link>
      ) : null}
    </details>
  );
}

/** What Thailand listens to now (#117). The other chart and the moves are on the Search page. */
function Popular({ guildId }: { guildId: string }) {
  const id = useId();
  const [chart, setChart] = useState<Chart | "unavailable" | null>(null);
  useEffect(() => {
    let live = true;
    void getChart("th").then((found) => live && setChart(found));
    return () => {
      live = false;
    };
  }, []);
  if (chart === null) return null;
  return (
    <>
      <h3 id={id} className="lead">
        เพลงฮิตในไทยตอนนี้
      </h3>
      {chart === "unavailable" ? (
        <p className="empty">ชาร์ตนี้ยังโหลดไม่ได้ แหล่งข้อมูลไม่ตอบ ลองใหม่ภายหลัง</p>
      ) : (
        <>
          <ol className="rows" aria-labelledby={id}>
            {chart.entries.slice(0, CHART_SHOWN).map((entry) => (
              <PickRow
                key={entry.rank}
                guildId={guildId}
                song={{ title: entry.title, uri: queryOf(entry), artist: entry.artist, artwork: entry.artwork }}
                onPlay={(song) => addSong({ id: guildId }, song)}
                testId="chart-entry"
              />
            ))}
          </ol>
          <p className="by">จาก Apple Music</p>
        </>
      )}
    </>
  );
}
