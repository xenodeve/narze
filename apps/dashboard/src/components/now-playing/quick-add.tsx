"use client";

import dynamic from "next/dynamic";
import { type ReactNode, useState } from "react";
import type { PlayTarget } from "@/components/select-server";
import { SkeletonRows } from "@/components/skeleton";
import { playInGuild, undoPlayNow } from "@/lib/control";
import styles from "./side-panel.module.css";

// Loaded when it is first shown: most visits only read the Queue (#140).
const CatalogSearch = dynamic(() => import("@/components/catalog").then((m) => m.CatalogSearch), {
  ssr: false,
  loading: () => <SkeletonRows rows={3} />,
});

/** What is said once a song went into this server's Queue. */
export const ADDED = {
  add: (title: string) => `เพิ่ม ${title} แล้ว`,
  next: (title: string) => `เพิ่ม ${title} เป็นเพลงถัดไปแล้ว`,
  now: (title: string) => `เล่น ${title} แล้ว`,
};

/**
 * The quick-add of spec #85: a search whose pick goes straight into this server's Queue. `idle` is what
 * it offers until something is typed.
 */
export function QuickAdd({
  guildId,
  idle,
  fieldLast,
}: {
  guildId: string;
  idle?: (play: (item: PlayTarget) => void) => ReactNode;
  fieldLast?: boolean;
}) {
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
      <CatalogSearch
        guildId={guildId}
        onPlay={(item) => void add(item)}
        idle={idle?.((item) => void add(item))}
        fieldLast={fieldLast}
      />
    </>
  );
}
