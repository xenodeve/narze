"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import { SkeletonRows } from "@/components/skeleton";
import { playInGuild } from "@/lib/control";
import styles from "./side-panel.module.css";

// Loaded when it is first shown: most visits only read the Queue (#140).
const CatalogSearch = dynamic(() => import("@/components/catalog").then((m) => m.CatalogSearch), {
  ssr: false,
  loading: () => <SkeletonRows rows={3} />,
});

/** The quick-add of spec #85: a search whose pick goes straight into this server's Queue. */
export function QuickAdd({ guildId }: { guildId: string }) {
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  const add = async (item: { title: string; query: string }) => {
    setStatus(null);
    const result = await playInGuild(guildId, item.query);
    setStatus(
      result.ok ? { ok: true, text: `เพิ่ม ${item.title} แล้ว` } : { ok: false, text: result.text ?? "เพิ่มไม่สำเร็จ" },
    );
  };

  return (
    <>
      {status ? (
        <p role="status" className={status.ok ? styles.done : styles.error}>
          {status.text}
        </p>
      ) : null}
      <CatalogSearch onPlay={(item) => void add(item)} />
    </>
  );
}
