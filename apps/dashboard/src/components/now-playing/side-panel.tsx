"use client";

import { type ReactNode, useState } from "react";
import { CatalogSearch } from "@/components/catalog";
import type { PlayTarget } from "@/components/select-server";
import { playInGuild, undoPlayNow } from "@/lib/control";
import pill from "@/styles/pill-tabs.module.css";
import styles from "./side-panel.module.css";

const ADDED = {
  add: (title: string) => `เพิ่ม ${title} แล้ว`,
  next: (title: string) => `เพิ่ม ${title} เป็นเพลงถัดไปแล้ว`,
  now: (title: string) => `เล่น ${title} แล้ว`,
};

/**
 * The guild page's right column (DESIGN.md §5): Queue and Search tabs. Search here is the
 * quick-add of spec #85 — a pick goes straight into this server.
 */
export function SidePanel({ guildId, queue }: { guildId: string; queue: ReactNode }) {
  const [tab, setTab] = useState<"queue" | "search">("queue");
  // Search mounts the first time it is opened, then stays: switching back keeps the query (#174).
  const [searchOpened, setSearchOpened] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string; undo?: string } | null>(null);

  const add = async (item: PlayTarget) => {
    setStatus(null);
    const result = await playInGuild(guildId, item.query, item.how);
    setStatus(
      result.ok
        ? { ok: true, text: ADDED[item.how ?? "add"](item.title), undo: result.undo }
        : { ok: false, text: result.text ?? "เพิ่มไม่สำเร็จ" },
    );
  };
  const undo = async (id: string) => {
    setStatus({ ok: true, text: "กำลังเลิกทำ" });
    setStatus(await undoPlayNow(guildId, id));
  };

  return (
    <div className={styles.panel}>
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
      <div id="pane-queue" role="tabpanel" aria-labelledby="tab-queue" className={styles.pane} hidden={tab !== "queue"}>
        {queue}
      </div>
      <div
        id="pane-search"
        role="tabpanel"
        aria-labelledby="tab-search"
        className={styles.pane}
        hidden={tab !== "search"}
      >
        {searchOpened ? (
          <>
            {status ? (
              <p role="status" className={status.ok ? styles.done : styles.error}>
                {status.text}
                {status.undo ? (
                  <button type="button" className={styles.undo} onClick={() => void undo(status.undo ?? "")}>
                    เลิกทำ
                  </button>
                ) : null}
              </p>
            ) : null}
            <CatalogSearch guildId={guildId} onPlay={(item) => void add(item)} />
          </>
        ) : null}
      </div>
    </div>
  );
}
