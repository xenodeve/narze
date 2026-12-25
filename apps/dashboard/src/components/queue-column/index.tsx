"use client";

import dynamic from "next/dynamic";
import { Finder } from "@/components/finder";
import { LoadError } from "@/components/load-error";
import { inPlace } from "@/components/part";
import { Skeleton, SkeletonRows } from "@/components/skeleton";
import { useQueueHidden } from "@/lib/queue-hidden";
import { retryPlayer, usePlayer } from "@/lib/use-player";
import styles from "./queue-column.module.css";

const QueuePanel = inPlace(
  dynamic(() => import("@/components/queue-panel").then((m) => m.QueuePanel), {
    ssr: false,
    loading: () => <SkeletonRows rows={3} />,
  }),
);

interface QueueColumnProps {
  /** Empty while the Current Guild is not known yet: the column keeps its place. */
  guildId: string;
  userId: string;
  page: "song" | "search" | "other";
}

/**
 * The Queue of one Guild, beside every page of a wide screen (#187, DESIGN.md §4), under the field that adds
 * to it (#207). In the app shell, so it stays as it is while pages change. The song page can hide it (#189).
 * A phone has none: the player has its own Queue (#188).
 */
export function QueueColumn({ guildId, userId, page }: QueueColumnProps) {
  const view = usePlayer(guildId, userId);
  const hidden = useQueueHidden() && page === "song";
  // Not this user's server: its page says so. A failed load says so once, on the song page itself.
  if (view.status === "forbidden" || (view.status === "failed" && page === "song")) return null;
  return (
    // Hidden, not removed: what was typed in its field is there when it comes back.
    <aside
      className={styles.column}
      hidden={hidden}
      aria-label="คิวเพลง"
      data-queue-column={hidden ? undefined : ""}
      data-testid="queue-column"
    >
      {view.status === "loading" ? (
        <div role="status" aria-busy="true" aria-label="กำลังโหลดคิว" data-testid="skeleton-side">
          {page === "search" ? null : <Skeleton className={styles.waiting} />}
          <SkeletonRows rows={3} />
        </div>
      ) : view.status === "failed" ? (
        <LoadError onRetry={() => retryPlayer(guildId, userId)}>โหลดคิวไม่ได้</LoadError>
      ) : (
        // Another Guild starts afresh: no search nor unsent edit of the last one.
        <Finder
          key={guildId}
          guildId={guildId}
          label="เพิ่มเพลง ค้นหาหรือวางลิงก์"
          locked={!view.permission.canControl}
          searchable={page !== "search"}
          className={styles.field}
        >
          <QueuePanel guildId={guildId} player={view} />
        </Finder>
      )}
    </aside>
  );
}
