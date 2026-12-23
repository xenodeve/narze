"use client";

import { type ComponentProps, useState } from "react";
import { QueuePanel } from "@/components/queue-panel";
import type { PlayerView } from "@/lib/use-player";
import pill from "@/styles/pill-tabs.module.css";
import { QuickAdd } from "./quick-add";
import styles from "./side-panel.module.css";

/**
 * What the app shell's Queue column holds (DESIGN.md §4): Queue and Search tabs. `queueOnly` is the Search page,
 * which has the larger search itself; what was typed here is kept meanwhile.
 */
export function SidePanel({
  guildId,
  player,
  queueOnly,
  idle,
}: {
  guildId: string;
  player: Extract<PlayerView, { status: "ready" }>;
  queueOnly: boolean;
  /** What its search offers until something is typed. */
  idle?: ComponentProps<typeof QuickAdd>["idle"];
}) {
  const [tab, setTab] = useState<"queue" | "search">("queue");
  // Search mounts the first time it is opened, then stays: switching back keeps the query (#174).
  const [searchOpened, setSearchOpened] = useState(false);

  const shown = queueOnly ? "queue" : tab;
  const { state } = player;
  return (
    <div className={styles.panel}>
      {queueOnly ? null : (
        <div role="tablist" aria-label="คิวและค้นหา" className={pill.tabs}>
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
              className={pill.tab}
              onClick={() => {
                setTab(value);
                if (value === "search") setSearchOpened(true);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <div
        id="pane-queue"
        {...(queueOnly ? {} : { role: "tabpanel", "aria-labelledby": "tab-queue" })}
        className={styles.pane}
        hidden={shown !== "queue"}
      >
        <QueuePanel
          guildId={guildId}
          queue={state?.queue ?? []}
          revision={state?.revision ?? 0}
          permission={player.permission}
          jumping={player.jumping}
        />
      </div>
      <div
        id="pane-search"
        role="tabpanel"
        aria-labelledby="tab-search"
        className={styles.pane}
        hidden={shown !== "search"}
      >
        {searchOpened ? <QuickAdd guildId={guildId} idle={idle} /> : null}
      </div>
    </div>
  );
}
