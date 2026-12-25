"use client";

import dynamic from "next/dynamic";
import { BotStatusCard } from "@/components/bot-status-card";
import { LockReason } from "@/components/controls/parts";
import { LoadError } from "@/components/load-error";
import { Idle } from "@/components/now-playing/idle";
import { VoiceChoice } from "@/components/now-playing/voice-choice";
import { VoiceLine } from "@/components/now-playing/voice-line";
import { Often } from "@/components/often";
import { inPlace } from "@/components/part";
import { RoomList } from "@/components/room-list";
import { Skeleton, SkeletonRows } from "@/components/skeleton";
import { SongSharing } from "@/components/song-sharing";
import { useCurrentGuild } from "@/lib/current-guild";
import { useUserId } from "@/lib/session";
import { useGuildSettings } from "@/lib/settings";
import { retryGuilds, useGuilds } from "@/lib/use-guilds";
import { retryPlayer, usePlayer } from "@/lib/use-player";
import styles from "./home.module.css";

// Only for the Queue of a Player that stands still with songs in it.
const QueuePanel = inPlace(dynamic(() => import("@/components/queue-panel").then((m) => m.QueuePanel), { ssr: false }));

/**
 * Home (#207), and what a phone's player lies over on a server's page (#188): how the server in use is,
 * what it plays often, the user's servers and their privacy. Nothing until the session is known: a
 * signed-out visitor would see the page flash before the sign-in page takes its place (#192).
 */
export function Home({ guildId }: { guildId?: string }) {
  const userId = useUserId();
  const current = useCurrentGuild(userId);
  if (!userId) return null;
  const id = guildId ?? (current.status === "ready" ? current.guild?.id : undefined);
  return (
    <div className={styles.home}>
      <h1 className="sr-only">หน้าแรก</h1>
      <BotStatusCard />
      {id ? <Room key={id} guildId={id} userId={userId} /> : null}
      <section aria-labelledby="servers-title">
        <h2 id="servers-title" className="lead">
          เซิร์ฟเวอร์ของคุณ
        </h2>
        <Servers userId={userId} currentId={id} />
      </section>
      <section aria-labelledby="privacy-title">
        <h2 id="privacy-title" className="lead">
          ความเป็นส่วนตัว
        </h2>
        <SongSharing key={userId} />
      </section>
    </div>
  );
}

/** One server: what is wrong with it or why nothing plays, and the songs to start from. */
function Room({ guildId, userId }: { guildId: string; userId: string }) {
  const view = usePlayer(guildId, userId);
  const [settings] = useGuildSettings(guildId);
  if (view.status === "loading") {
    return (
      <div role="status" aria-busy="true" aria-label="กำลังโหลดสถานะเพลง" data-testid="player-skeleton">
        <Skeleton className={styles.waiting} />
        <SkeletonRows rows={4} />
      </div>
    );
  }
  if (view.status === "forbidden") {
    return (
      <p role="alert" className="empty">
        คุณไม่ได้อยู่ในเซิร์ฟเวอร์นี้ หรือบอทยังไม่ได้เข้าเซิร์ฟเวอร์
      </p>
    );
  }
  if (view.status === "failed") {
    return <LoadError onRetry={() => retryPlayer(guildId, userId)}>โหลดสถานะเพลงไม่ได้</LoadError>;
  }
  const { state, permission, voice } = view;
  const { canControl, reason } = permission;
  const playing = Boolean(state?.current);
  return (
    <div className="enter">
      {playing ? null : (
        <>
          <Idle
            heading="h2"
            outfit={settings.status === "ready" ? settings.view.settings.avatar : undefined}
            locked={!canControl}
          />
          {state?.recovering ? (
            <p className="by" data-testid="recovering" role="status">
              กำลังกู้คิวหลังบอทรีสตาร์ท…
            </p>
          ) : null}
          {/* An Idle Player (spec #27): the queue ended and 24/7 keeps the Bot in voice. */}
          {state && !state.recovering && state.twentyFourSeven && state.voiceChannelId ? (
            <p className="by" data-testid="idle-247">
              24/7 · บอทรออยู่ในห้องเสียง
            </p>
          ) : null}
          <VoiceLine voice={voice} />
        </>
      )}
      {canControl ? null : <LockReason permission={permission} testId={playing ? undefined : "control-reason"} />}
      {!playing && state?.queue.length ? <QueuePanel guildId={guildId} player={view} /> : null}
      <Often guildId={guildId} />
      {!playing && (reason === "server-owner" || reason === "bot-owner") ? (
        <div className={styles.channel}>
          <VoiceChoice guildId={guildId} />
        </div>
      ) : null}
    </div>
  );
}

/** The signed-in user's Mutual Guilds, live (#99). */
function Servers({ userId, currentId }: { userId: string; currentId: string | undefined }) {
  const view = useGuilds(userId);
  if (view.status === "loading") {
    return (
      <div role="status" aria-busy="true" aria-label="กำลังโหลดรายชื่อเซิร์ฟเวอร์">
        <SkeletonRows rows={3} />
      </div>
    );
  }
  if (view.status === "failed") {
    return <LoadError onRetry={() => retryGuilds(userId)}>โหลดรายชื่อเซิร์ฟเวอร์ไม่ได้</LoadError>;
  }
  if (view.guilds.length === 0) {
    return <p className="empty enter">ยังไม่มีเซิร์ฟเวอร์ที่คุณกับบอทอยู่ด้วยกัน ชวนบอทเข้าเซิร์ฟเวอร์ก่อนแล้วกลับมาดูอีกที</p>;
  }
  return (
    <div className="enter">
      <RoomList guilds={view.guilds} currentId={currentId} />
    </div>
  );
}
