"use client";

import { PanelRightIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import Link from "next/link";
import { GuildAvatar } from "@/components/guild-avatar";
import { LoadError } from "@/components/load-error";
import { Skeleton } from "@/components/skeleton";
import { setQueueHidden, useQueueHidden } from "@/lib/queue-hidden";
import { useGuildSettings } from "@/lib/settings";
import { usePlayer } from "@/lib/use-player";
import styles from "./now-playing.module.css";
import { Stage } from "./stage";

/** The song page while its Player loads (#172): the real stage's place, so nothing moves when it lands. */
export function PlayerSkeleton() {
  return (
    <div
      className={styles.page}
      role="status"
      aria-busy="true"
      aria-label="กำลังโหลดสถานะเพลง"
      data-testid="player-skeleton"
    >
      <div className={`${styles.stage} ${styles.loading}`} data-testid="skeleton-stage">
        <Skeleton className={styles.stageFill} />
      </div>
    </div>
  );
}

/** Hides and shows the Queue beside the song page (#189). There is none beside it on a phone, nor this button. */
function QueueToggle() {
  const hidden = useQueueHidden();
  const label = hidden ? "แสดงคิว" : "ซ่อนคิว";
  return (
    <button type="button" className={styles.queueToggle} title={label} onClick={() => setQueueHidden(!hidden)}>
      <HugeiconsIcon icon={PanelRightIcon} size={20} strokeWidth={1.75} aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
}

/**
 * Now Playing for one Guild, as a page: the stage with controls (#100, #101). Its Queue is in the app
 * shell (#187), and so is a phone's player while a song plays (#188). `alone` is false in a layout that
 * has the Queue and adding songs beside it (#199), so the stage has neither.
 */
export function NowPlaying({ guildId, userId, alone = true }: { guildId: string; userId: string; alone?: boolean }) {
  const view = usePlayer(guildId, userId);
  const [settings] = useGuildSettings(guildId);
  const outfit = settings.status === "ready" ? settings.view.settings.avatar : undefined;
  if (view.status === "loading") return <PlayerSkeleton />;
  if (view.status === "forbidden") {
    return (
      <p role="alert" className={styles.notice}>
        คุณไม่ได้อยู่ในเซิร์ฟเวอร์นี้ หรือบอทยังไม่ได้เข้าเซิร์ฟเวอร์
      </p>
    );
  }
  if (view.status === "failed") return <LoadError>โหลดสถานะเพลงไม่ได้</LoadError>;
  const { state, permission, voice } = view;
  return (
    <div className={styles.page}>
      <Stage
        guildId={guildId}
        state={state}
        permission={permission}
        voice={voice}
        canAdd={alone}
        outfit={outfit}
        before={(mood) =>
          state?.current ? (
            <span className={styles.avatar} aria-hidden="true">
              <GuildAvatar
                outfit={outfit}
                size={40}
                state={state.paused ? "default" : "working"}
                color={mood}
                testId="now-avatar"
              />
            </span>
          ) : null
        }
        after={
          <>
            {alone ? <QueueToggle /> : null}
            <Link className={styles.settingsLink} href={`/guilds/${guildId}/settings`}>
              ตั้งค่าเซิร์ฟเวอร์
            </Link>
          </>
        }
      />
    </div>
  );
}
