"use client";

import { type ComponentProps, useState } from "react";
import { QueuePanel } from "@/components/queue-panel";
import type { PlayerView } from "@/lib/use-player";
import { QuickAdd } from "./quick-add";
import styles from "./side-panel.module.css";

/** The lower half of the phone's split screen (#198): Queue and Search tabs. */
export function SidePanel({
  guildId,
  player,
  idle,
}: {
  guildId: string;
  player: Extract<PlayerView, { status: "ready" }>;
  /** What its search offers until something is typed. */
  idle?: ComponentProps<typeof QuickAdd>["idle"];
}) {
  const [tab, setTab] = useState<"queue" | "search">("queue");
  // Search mounts the first time it is opened, then stays: switching back keeps the query (#174).
  const [searchOpened, setSearchOpened] = useState(false);

  return (
    <div className={styles.panel}>
      <div role="tablist" aria-label="คิวและค้นหา" className="tabs">
        {(
          [
            ["queue", "คิว"],
            ["search", "ค้นหา"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="tab"
            id={`tab-${value}`}
            aria-selected={tab === value}
            aria-controls={`pane-${value}`}
            onClick={() => {
              setTab(value);
              if (value === "search") setSearchOpened(true);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div id="pane-queue" role="tabpanel" aria-labelledby="tab-queue" className={styles.pane} hidden={tab !== "queue"}>
        <QueuePanel guildId={guildId} player={player} />
      </div>
      <div
        id="pane-search"
        role="tabpanel"
        aria-labelledby="tab-search"
        className={styles.pane}
        hidden={tab !== "search"}
      >
        {searchOpened ? <QuickAdd guildId={guildId} idle={idle} /> : null}
      </div>
    </div>
  );
}
