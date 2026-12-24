"use client";

import type { PlayPermission } from "@narze/shared";
import { useEffect, useRef, useState } from "react";
import { Thinking } from "@/components/catalog/thinking";
import { GuildIcon } from "@/components/guild-icon";
import { LoadError } from "@/components/load-error";
import { playPermissions } from "@/lib/catalog";
import { type PlayHow, REASON_TH } from "@/lib/control";
import styles from "./select-server.module.css";

/** A track (or link) to play from a browse page. */
export interface PlayTarget {
  title: string;
  query: string;
  /** Absent: the end of the Queue. */
  how?: PlayHow;
}

/**
 * Chooses the Current Guild (#186): from the top bar at any time, or, with `adding`, for a song that
 * has no server to go to yet. Each Mutual Guild shows whether the user can play there, and why not
 * (the same Control Permission ladder the Backend enforces); a song can only go where they can.
 */
export function SelectServer({
  open,
  adding,
  currentId,
  onPick,
  onClose,
}: {
  open: boolean;
  adding?: string;
  currentId?: string;
  onPick: (guild: { id: string; name: string }) => void;
  onClose: () => void;
}) {
  const forSong = adding !== undefined;
  const dialog = useRef<HTMLDialogElement>(null);
  const [guilds, setGuilds] = useState<PlayPermission[] | null | "failed">(null);
  // Bumped by "ลองอีกครั้ง" (#176): asks for the list again without leaving the dialog.
  const [attempt, setAttempt] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` exists only to run this again
  useEffect(() => {
    if (!open) {
      dialog.current?.close();
      return;
    }
    setGuilds(null);
    // A retry runs this again while the dialog is open; showModal() would throw on an open one.
    if (!dialog.current?.open) dialog.current?.showModal();
    let live = true;
    void playPermissions().then((list) => {
      if (!live) return;
      // For a song, where you can play comes first; otherwise the menu's own order (Discord's).
      setGuilds(list ? (forSong ? [...list].sort((a, b) => Number(b.canPlay) - Number(a.canPlay)) : list) : "failed");
    });
    return () => {
      live = false;
    };
  }, [open, forSong, attempt]);

  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      onClose={onClose}
      aria-label={forSong ? "เลือกเซิร์ฟเวอร์" : "เปลี่ยนเซิร์ฟเวอร์"}
    >
      <h2 className={styles.title}>{forSong ? "เลือกเซิร์ฟเวอร์" : "เปลี่ยนเซิร์ฟเวอร์"}</h2>
      {adding ? <p className={styles.what}>เลือกครั้งเดียว แล้ว {adding} กับเพลงต่อ ๆ ไปจะเพิ่มที่นั่น</p> : null}
      {guilds === null ? (
        // Closed, it must not load or run the orb.
        open ? (
          <Thinking label="กำลังโหลดเซิร์ฟเวอร์" />
        ) : null
      ) : guilds === "failed" ? (
        <LoadError onRetry={() => setAttempt((n) => n + 1)}>โหลดรายชื่อเซิร์ฟเวอร์ไม่ได้</LoadError>
      ) : guilds.length === 0 ? (
        <p className={`${styles.note} enter`}>ยังไม่มีเซิร์ฟเวอร์ที่มีบอทอยู่</p>
      ) : (
        <ul className={`${styles.list} enter`}>
          {guilds.map((g) => (
            <li key={g.guildId}>
              <button
                type="button"
                className={styles.guild}
                disabled={forSong && !g.canPlay}
                aria-current={g.guildId === currentId ? "true" : undefined}
                onClick={() => onPick({ id: g.guildId, name: g.name })}
              >
                <GuildIcon guildId={g.guildId} name={g.name} iconUrl={g.iconUrl} size={32} />
                <span className={styles.text}>
                  <span className={styles.name}>{g.name}</span>
                  {g.canPlay ? null : <span className={styles.reason}>{REASON_TH[g.reason]}</span>}
                </span>
                {g.guildId === currentId ? (
                  <span className={styles.chip}>ใช้อยู่</span>
                ) : forSong ? (
                  <span className={styles.chip} data-tone={g.canPlay ? "ok" : "offline"}>
                    {g.canPlay ? "เล่นได้" : "ล็อก"}
                  </span>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className={styles.actions}>
        <button type="button" className={styles.close} onClick={onClose}>
          ปิด
        </button>
      </div>
    </dialog>
  );
}
