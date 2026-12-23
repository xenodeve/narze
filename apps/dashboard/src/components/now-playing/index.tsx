"use client";

import { MusicNote01Icon } from "@hugeicons/core-free-icons";
import dynamic from "next/dynamic";
import type { CSSProperties } from "react";
import { Icon } from "@/components/icon";
import { LoadError } from "@/components/load-error";
import { Skeleton } from "@/components/skeleton";
import { setQueueHidden, useQueueHidden } from "@/lib/queue-hidden";
import { useGuildSettings } from "@/lib/settings";
import { usePlayer } from "@/lib/use-player";
import { useWide } from "@/lib/use-wide";
import styles from "./now-playing.module.css";
import { Stage, type StageLayout } from "./stage";
import { VoiceChoice } from "./voice-choice";

// Only while nothing plays (#140).
const Often = dynamic(() => import("@/components/often").then((m) => m.Often), { ssr: false });

/** The song page while its Player loads (#172): the real stage's place, so nothing moves when it lands. */
export function PlayerSkeleton({ layout = "sheet" }: { layout?: StageLayout }) {
  return (
    <div className={layout === "sheet" ? styles.page : undefined}>
      <div
        className={styles.stage}
        data-layout={layout}
        data-playing
        style={{ "--mood": "transparent" } as CSSProperties}
        role="status"
        aria-busy="true"
        aria-label="กำลังโหลดสถานะเพลง"
        data-testid="player-skeleton"
      >
        <div className={styles.art} data-testid="skeleton-stage">
          <Skeleton className={styles.artEmpty} />
        </div>
        <div className={styles.lines}>
          <Skeleton />
          <Skeleton />
        </div>
      </div>
    </div>
  );
}

/** Hides and shows the Queue beside the song page (#189). There is none beside it on a phone, nor this button. */
function QueueToggle() {
  const hidden = useQueueHidden();
  return (
    <button type="button" className="btn" aria-expanded={!hidden} onClick={() => setQueueHidden(!hidden)}>
      <Icon icon={MusicNote01Icon} />
      {hidden ? "เปิดคิว" : "ซ่อนคิว"}
    </button>
  );
}

/**
 * Now Playing for one Guild (#100, #101): the stage with its controls, or the Bot at rest and what to
 * start with. Alone in the middle of the page as `sheet`, with its Queue in the app shell (#187); the two
 * other layouts have the Queue and adding songs beside it (#199).
 */
export function NowPlaying({
  guildId,
  userId,
  layout = "sheet",
}: {
  guildId: string;
  userId: string;
  layout?: Exclude<StageLayout, "phone">;
}) {
  const wide = useWide();
  const view = usePlayer(guildId, userId);
  const [settings] = useGuildSettings(guildId);
  if (view.status === "loading") return <PlayerSkeleton layout={layout} />;
  if (view.status !== "ready") {
    return (
      <div className={layout === "sheet" ? styles.page : undefined}>
        {view.status === "failed" ? (
          <LoadError>โหลดสถานะเพลงไม่ได้</LoadError>
        ) : (
          <p role="alert" className="empty">
            คุณไม่ได้อยู่ในเซิร์ฟเวอร์นี้ หรือบอทยังไม่ได้เข้าเซิร์ฟเวอร์
          </p>
        )}
      </div>
    );
  }
  const { state, permission, voice } = view;
  const owner = permission.reason === "server-owner" || permission.reason === "bot-owner";
  const voiceChoice = owner && !state?.current ? <VoiceChoice key={guildId} guildId={guildId} /> : null;
  const stage = (
    <Stage
      guildId={guildId}
      state={state}
      permission={permission}
      voice={voice}
      layout={layout}
      outfit={settings.status === "ready" ? settings.view.settings.avatar : undefined}
      idle={layout === "sheet" ? <Often key={guildId} guildId={guildId} /> : voiceChoice}
    />
  );
  if (layout !== "sheet") return stage;
  return (
    <div className={styles.page}>
      {stage}
      <div className={styles.foot}>
        {wide ? <QueueToggle /> : null}
        {voiceChoice}
      </div>
    </div>
  );
}
