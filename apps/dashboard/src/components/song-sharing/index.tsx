"use client";

import { useEffect, useId, useState } from "react";
import { LoadError } from "@/components/load-error";
import { SkeletonRows } from "@/components/skeleton";
import { Switch } from "@/components/switch";
import { saveSongSharing, songSharing } from "@/lib/history";
import styles from "./song-sharing.module.css";

/** Whether others see which songs I played (#195). It shows what is saved, never a guess. Mounted per user. */
export function SongSharing() {
  const [shared, setShared] = useState<boolean | "loading" | "failed">("loading");
  /** The `id` is its key: the same words said again are a new element, which a screen reader reads out (#212). */
  const [note, setNote] = useState<{ ok: boolean; id: number } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const id = useId();
  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` asks again.
  useEffect(() => {
    let live = true;
    void songSharing().then((mine) => live && setShared(mine?.shared ?? "failed"));
    return () => {
      live = false;
    };
  }, [attempt]);
  if (shared === "loading") {
    return (
      <div role="status" aria-busy="true" aria-label="กำลังโหลดการตั้งค่าความเป็นส่วนตัว">
        <SkeletonRows rows={1} />
      </div>
    );
  }
  if (shared === "failed") {
    const retry = () => {
      setShared("loading");
      setAttempt((n) => n + 1);
    };
    return <LoadError onRetry={retry}>โหลดการตั้งค่าความเป็นส่วนตัวไม่ได้</LoadError>;
  }
  const change = async (next: boolean) => {
    // One save at a time, so the last answer is what is stored.
    if (saving) return;
    setSaving(true);
    setShared(next);
    const saved = await saveSongSharing({ shared: next });
    // Only the answer may have been lost: what is stored is asked for before the switch goes back.
    const stored = saved ?? (await songSharing());
    setSaving(false);
    setShared(stored?.shared ?? !next);
    setNote((last) => ({ ok: stored?.shared === next, id: (last?.id ?? 0) + 1 }));
  };
  return (
    <>
      <label htmlFor={id} className={`${styles.share} enter`}>
        <span className="tx">
          <b>ให้คนในห้องเห็นเพลงที่ฉันเปิดบ่อย</b>
          <small>ใช้แนะนำเพลงตอนคิวว่าง เพลงที่กดหัวใจไม่มีใครเห็นนอกจากคุณ</small>
        </span>
        <Switch id={id} checked={shared} onChange={(on) => void change(on)} />
      </label>
      {/* Always there: words in a new region are often not read out. */}
      <div role="status">
        {note?.ok ? (
          <p key={note.id} className={`by enter ${styles.note}`} data-saving={saving || undefined}>
            บันทึกแล้ว
          </p>
        ) : null}
      </div>
      {note && !note.ok ? (
        <p
          key={note.id}
          role="alert"
          className={`by enter ${styles.note} ${styles.error}`}
          data-saving={saving || undefined}
        >
          บันทึกไม่สำเร็จ ลองอีกครั้ง
        </p>
      ) : null}
    </>
  );
}
