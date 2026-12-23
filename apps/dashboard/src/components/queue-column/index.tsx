"use client";

import dynamic from "next/dynamic";
import { LoadError } from "@/components/load-error";
import { Skeleton, SkeletonRows } from "@/components/skeleton";
import { useQueueHidden } from "@/lib/queue-hidden";
import { retryPlayer, usePlayer } from "@/lib/use-player";
import { useWide } from "@/lib/use-wide";
import styles from "./queue-column.module.css";

const SidePanel = dynamic(() => import("@/components/now-playing/side-panel").then((m) => m.SidePanel), {
  ssr: false,
  loading: QueueSkeleton,
});

function QueueSkeleton() {
  return (
    <div className={styles.skeleton} role="status" aria-busy="true" aria-label="กำลังโหลดคิว" data-testid="skeleton-side">
      <Skeleton className={styles.tabs} />
      <SkeletonRows rows={3} />
    </div>
  );
}

interface QueueColumnProps {
  /** Empty while the Current Guild is not known yet: the column keeps its place. */
  guildId: string;
  userId: string;
  page: "song" | "search" | "other";
}

/**
 * The Queue of one Guild, beside every page of a wide screen (#187, DESIGN.md §4). In the app shell,
 * so it stays as it is while pages change. The song page can hide it (#189). On a phone it is under the song page only, while nothing
 * plays: the player has its own (#188). It does not load anywhere else.
 */
export function QueueColumn(props: QueueColumnProps) {
  const wide = useWide();
  return wide || props.page === "song" ? <Column {...props} wide={wide} /> : null;
}

function Column({ guildId, userId, page, wide }: QueueColumnProps & { wide: boolean }) {
  const view = usePlayer(guildId, userId);
  const hidden = useQueueHidden() && wide && page === "song";
  // Not this user's server: its page says so. A failed load says so once, on the song page itself.
  if (view.status === "forbidden" || (view.status === "failed" && page === "song")) return null;
  if (!wide && view.status === "ready" && view.state?.current) return null;
  return (
    // Hidden, not removed: what was typed in its Search tab is there when it comes back.
    <aside
      className={styles.column}
      hidden={hidden}
      aria-label="คิวเพลง"
      data-queue-column={hidden ? undefined : ""}
      data-testid="queue-column"
    >
      {view.status === "loading" ? (
        <QueueSkeleton />
      ) : view.status === "failed" ? (
        <LoadError onRetry={() => retryPlayer(guildId, userId)}>โหลดคิวไม่ได้</LoadError>
      ) : (
        // Another Guild starts afresh: no search, tab or unsent edit of the last one.
        <SidePanel key={guildId} guildId={guildId} player={view} queueOnly={page === "search"} />
      )}
    </aside>
  );
}
