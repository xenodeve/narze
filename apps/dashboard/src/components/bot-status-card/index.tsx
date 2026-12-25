"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { extra } from "@/components/part";
import { useBotStatus } from "@/lib/use-bot-status";
import styles from "./bot-status-card.module.css";

// The avatar draws on a canvas; it loads after first paint and never blocks it.
const BotAvatar = extra(dynamic(() => import("bot-avatars").then((m) => m.BotAvatar), { ssr: false }));

/** How long a page may take to connect before that is a problem worth showing. */
const CONNECT_MS = 5000;

/**
 * Says when something is wrong with the Bot, and nothing while it is healthy (#185). The live region
 * itself stays, empty, so that assistive technology announces the change.
 */
export function BotStatusCard() {
  const { status } = useBotStatus();
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (status !== "connecting") return;
    const timer = setTimeout(() => setLate(true), CONNECT_MS);
    return () => clearTimeout(timer);
  }, [status]);
  const problem = status === "offline" ? "บอทออฟไลน์อยู่" : status === "connecting" && late ? "ยังเชื่อมต่อ Narze ไม่ได้" : null;

  return (
    <div role="status" aria-label="สถานะบอท">
      {problem ? (
        <div className={`${styles.card} enter`}>
          <div className={styles.avatar} aria-hidden="true">
            <BotAvatar type="clover" size={56} state="sleeping" headphones />
          </div>
          <div className={styles.body}>
            <p className={styles.status}>
              <span className={styles.dot} aria-hidden="true" />
              {problem}
            </p>
            <p className={styles.meta}>ตอนนี้สั่งเพลงจากเว็บไม่ได้ ข้อความนี้จะหายไปเองเมื่อกลับมาใช้ได้</p>
          </div>
        </div>
      ) : null}
    </div>
  );
}
