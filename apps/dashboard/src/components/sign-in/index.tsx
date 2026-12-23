"use client";

import { DiscordIcon, PauseIcon, PlayIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { ART_ROWS, hasArt } from "@/lib/art";
import { signIn } from "@/lib/session";
import styles from "./sign-in.module.css";

// Only drawn when there are no pictures; canvas, client-only.
const BotAvatar = dynamic(() => import("bot-avatars").then((m) => m.BotAvatar), { ssr: false });

type Step = "ready" | "waiting" | "failed";
const POSE = { ready: "default", waiting: "working", failed: "sleeping" } as const;

/**
 * Two rows of pictures drifting in opposite directions. Each row holds its eight pictures three
 * times and moves by one third, so the end of a turn looks like its start.
 */
function PictureRows({ onMissing }: { onMissing: () => void }) {
  const [still, setStill] = useState(false);
  return (
    <div className={styles.top}>
      <div className={styles.rows} data-still={still || undefined} data-testid="art-rows" aria-hidden="true">
        {ART_ROWS.map((row) => (
          <div key={row[0]?.src} className={styles.row} data-testid="art-row">
            {[0, 1, 2].flatMap((copy) =>
              row.map(({ src, y }) => (
                // biome-ignore lint/performance/noImgElement: small local pictures, already sized for this page
                <img
                  key={`${copy}-${src}`}
                  className={styles.tile}
                  style={{ objectPosition: `50% ${y}%` }}
                  src={src}
                  alt=""
                  onError={onMissing}
                />
              )),
            )}
          </div>
        ))}
      </div>
      <button
        type="button"
        className={`deep ${styles.stop}`}
        aria-label={still ? "เล่นภาพเคลื่อนไหว" : "หยุดภาพเคลื่อนไหว"}
        onClick={() => setStill(!still)}
      >
        <HugeiconsIcon icon={still ? PlayIcon : PauseIcon} size={20} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </div>
  );
}

/**
 * The page every signed-out visitor sees (#192), at whatever address they opened, so signing in
 * leaves them there. Ready, waiting for Discord (can be cancelled), or failed (can be retried).
 */
export function SignIn() {
  const [step, setStep] = useState<Step>("ready");
  const [art, setArt] = useState(hasArt);
  const attempt = useRef<AbortController | null>(null);
  const enter = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);

  // The pressed button is replaced, so the keyboard moves to the one that took its place.
  const shown = useRef(step);
  useEffect(() => {
    if (step === shown.current) return;
    shown.current = step;
    (step === "waiting" ? cancel : enter).current?.focus();
  }, [step]);

  const start = async () => {
    const mine = new AbortController();
    attempt.current = mine;
    setStep("waiting");
    const next = await signIn(mine.signal).then(
      () => "ready" as const,
      () => "failed" as const,
    );
    // A cancelled attempt already left this state, and another may have started since.
    if (attempt.current === mine) setStep(next);
  };
  const stop = () => {
    attempt.current?.abort();
    attempt.current = null;
    setStep("ready");
  };

  return (
    <div className={styles.page}>
      {art ? (
        <PictureRows onMissing={() => setArt(false)} />
      ) : (
        <div className={`${styles.top} ${styles.guide}`} aria-hidden="true">
          <BotAvatar type="clover" size={168} state={POSE[step]} headphones />
        </div>
      )}
      <div className={styles.say}>
        <div>
          <h1 className={styles.title}>อยากฟังอะไร เปิดให้ทั้งห้องฟัง</h1>
          <p className={styles.what}>ค้นหาเพลงแล้วเพิ่มเข้าคิวของห้องเสียง Discord ได้ทันที</p>
        </div>
        <div className={styles.enter}>
          {step === "failed" ? (
            <p role="alert" className={styles.failed}>
              <strong>เข้าสู่ระบบไม่สำเร็จ</strong> คุณอาจกดยกเลิกใน Discord หรือการเชื่อมต่อมีปัญหา
            </p>
          ) : null}
          {step === "waiting" ? (
            <p id="sign-in-waiting" role="status" className={`${styles.button} ${styles.waiting}`}>
              รอคุณยืนยันใน Discord
            </p>
          ) : (
            <button ref={enter} type="button" className={styles.button} onClick={() => void start()}>
              <HugeiconsIcon icon={DiscordIcon} size={24} strokeWidth={1.75} aria-hidden="true" />
              {step === "failed" ? "ลองเข้าสู่ระบบอีกครั้ง" : "เข้าสู่ระบบด้วย Discord"}
            </button>
          )}
          <div className={styles.after} data-waiting={step === "waiting" || undefined}>
            {step === "waiting" ? (
              <button
                ref={cancel}
                type="button"
                className={styles.cancel}
                aria-describedby="sign-in-waiting"
                onClick={stop}
              >
                ยกเลิก
              </button>
            ) : null}
            {/* What Discord hands over: the scopes in lib/session.ts plus the email Supabase Auth asks for. */}
            <p className={styles.sees}>
              Narze จะเห็นชื่อ รูปโปรไฟล์ อีเมล และรายชื่อเซิร์ฟเวอร์ของคุณ การเข้าสู่ระบบนี้ไม่ได้ให้สิทธิ์อ่านข้อความหรือโพสต์แทนคุณ
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
