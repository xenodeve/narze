"use client";

import { NowPlaying } from "@/components/now-playing";
import { QuickAdd } from "@/components/now-playing/quick-add";
import { QueuePanel } from "@/components/queue-panel";
import { SkeletonRows } from "@/components/skeleton";
import { usePlayer } from "@/lib/use-player";
import styles from "./split.module.css";

/** Split screen (#199, DESIGN.md §4): the song, its Queue and adding songs, side by side. */
export function Split({ guildId, userId }: { guildId: string; userId: string }) {
  const player = usePlayer(guildId, userId);
  // Not this user's server, or not loaded: said once, across the page.
  if (player.status === "forbidden" || player.status === "failed") {
    return <NowPlaying guildId={guildId} userId={userId} alone={false} />;
  }
  return (
    <div className={styles.split} data-testid="split">
      <NowPlaying guildId={guildId} userId={userId} alone={false} />
      <div className={styles.column} data-testid="split-queue">
        {player.status === "ready" ? (
          <QueuePanel
            guildId={guildId}
            queue={player.state?.queue ?? []}
            revision={player.state?.revision ?? 0}
            permission={player.permission}
            jumping={player.jumping}
          />
        ) : (
          <div role="status" aria-busy="true" aria-label="กำลังโหลดคิว">
            <SkeletonRows rows={3} />
          </div>
        )}
      </div>
      <section className={styles.column} aria-labelledby="add-title">
        <h2 id="add-title" className={styles.title}>
          เพิ่มเพลง
        </h2>
        <QuickAdd guildId={guildId} />
      </section>
    </div>
  );
}
