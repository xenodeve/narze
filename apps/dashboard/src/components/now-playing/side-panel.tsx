"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import { QueuePanel } from "@/components/queue-panel";
import { SkeletonRows } from "@/components/skeleton";
import { playInGuild } from "@/lib/control";
import type { PlayerView } from "@/lib/use-player";
import pill from "@/styles/pill-tabs.module.css";
import styles from "./side-panel.module.css";

// Loaded when the tab is first opened: most visits only read the Queue (#140).
const CatalogSearch = dynamic(() => import("@/components/catalog").then((m) => m.CatalogSearch), {
  ssr: false,
  loading: () => <SkeletonRows rows={3} />,
});

/**
 * What the app shell's Queue column holds (DESIGN.md §4): Queue and Search tabs. Search here is the
 * quick-add of spec #85 — a pick goes straight into this server. `queueOnly` is the Search page,
 * which has the larger search itself; what was typed here is kept meanwhile.
 */
export function SidePanel({
  guildId,
  player,
  queueOnly,
}: {
  guildId: string;
  player: Extract<PlayerView, { status: "ready" }>;
  queueOnly: boolean;
}) {
  const [tab, setTab] = useState<"queue" | "search">("queue");
  // Search mounts the first time it is opened, then stays: switching back keeps the query (#174).
  const [searchOpened, setSearchOpened] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  const add = async (item: { title: string; query: string }) => {
    setStatus(null);
    const result = await playInGuild(guildId, item.query);
    setStatus(
      result.ok ? { ok: true, text: `เพิ่ม ${item.title} แล้ว` } : { ok: false, text: result.text ?? "เพิ่มไม่สำเร็จ" },
    );
  };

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
        {searchOpened ? (
          <>
            {status ? (
              <p role="status" className={status.ok ? styles.done : styles.error}>
                {status.text}
              </p>
            ) : null}
            <CatalogSearch onPlay={(item) => void add(item)} />
          </>
        ) : null}
      </div>
    </div>
  );
}
