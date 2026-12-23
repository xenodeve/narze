"use client";

import type { GuildSummary, PlayerState } from "@narze/shared";
import Link from "next/link";
import { useId, useRef } from "react";
import { LockIcon, PauseButton, SkipButton } from "@/components/controls/parts";
import { Cover } from "@/components/cover";
import { GuildIcon } from "@/components/guild-icon";
import { LoadError } from "@/components/load-error";
import { NowPlaying } from "@/components/now-playing";
import { Progress } from "@/components/now-playing/progress";
import { SidePanel } from "@/components/now-playing/side-panel";
import { Skeleton, SkeletonRows } from "@/components/skeleton";
import { REASON_TH } from "@/lib/control";
import { useFocusHandover } from "@/lib/use-focus-handover";
import { retryGuilds, useGuilds } from "@/lib/use-guilds";
import { usePassingMessage, usePlayback } from "@/lib/use-playback";
import { type Permission, retryPlayer, usePlayer } from "@/lib/use-player";
import { retryPlayingGuilds, usePlayingGuilds } from "@/lib/use-playing-guilds";
import styles from "./rooms.module.css";

/**
 * All rooms (#199, DESIGN.md §4): every server of the user's where the Bot has a song, each with its own
 * pause and skip. With `guildId`, that server's song and Queue are beside the list.
 */
export function Rooms({ userId, guildId }: { userId: string; guildId?: string }) {
  const picked = guildId !== undefined;
  return (
    <div className={picked ? `${styles.rooms} ${styles.picked}` : styles.rooms} data-testid="rooms">
      <div className={styles.side}>
        {picked ? null : <h1 className={styles.title}>รวมห้อง</h1>}
        <RoomList userId={userId} guildId={guildId} />
      </div>
      {picked ? <PickedRoom guildId={guildId} userId={userId} /> : null}
    </div>
  );
}

function PickedRoom({ guildId, userId }: { guildId: string; userId: string }) {
  const player = usePlayer(guildId, userId);
  return (
    <div className={styles.room}>
      <NowPlaying guildId={guildId} userId={userId} alone={false} />
      {player.status === "ready" ? (
        <aside aria-label="คิวเพลง">
          <SidePanel guildId={guildId} player={player} queueOnly={false} />
        </aside>
      ) : null}
    </div>
  );
}

function RoomList({ userId, guildId }: { userId: string; guildId?: string }) {
  const guilds = useGuilds(userId);
  const playing = usePlayingGuilds(userId);
  const id = useId();
  if (guilds.status === "failed" || playing.status === "failed") {
    const retry = () => {
      if (guilds.status === "failed") retryGuilds(userId);
      if (playing.status === "failed") retryPlayingGuilds(userId);
    };
    return <LoadError onRetry={retry}>โหลดรายชื่อห้องไม่ได้</LoadError>;
  }
  if (guilds.status === "loading" || playing.status === "loading") {
    return (
      <div role="status" aria-busy="true" aria-label="กำลังโหลดรายชื่อห้อง">
        <SkeletonRows rows={4} />
      </div>
    );
  }
  if (guilds.guilds.length === 0) {
    return <p className={styles.note}>ยังไม่มีเซิร์ฟเวอร์ที่คุณกับบอทอยู่ด้วยกัน</p>;
  }
  // In the order of the server list, so a card stays where it is when another room starts.
  const busy = guilds.guilds.filter((g) => playing.ids.has(g.id));
  const idle = guilds.guilds.filter((g) => !playing.ids.has(g.id));
  return (
    <>
      <section aria-labelledby={`${id}-busy`}>
        <h2 id={`${id}-busy`} className={styles.heading}>
          กำลังเล่น <span className="num">{busy.length}</span> ห้อง
        </h2>
        {busy.length === 0 ? (
          <p className={styles.note}>ตอนนี้ยังไม่มีห้องไหนเปิดเพลง เลือกเซิร์ฟเวอร์แล้วเพิ่มเพลงแรกได้เลย</p>
        ) : (
          <ul className={styles.cards}>
            {busy.map((guild) => (
              <RoomCard key={guild.id} guild={guild} userId={userId} selected={guild.id === guildId} />
            ))}
          </ul>
        )}
      </section>
      {idle.length > 0 ? (
        <section aria-labelledby={`${id}-idle`}>
          <h2 id={`${id}-idle`} className={styles.heading}>
            ยังว่าง
          </h2>
          <ul className={styles.idle}>
            {idle.map((guild) => (
              <li key={guild.id}>
                <Link
                  className={styles.idleRow}
                  href={`/guilds/${guild.id}`}
                  prefetch={false}
                  aria-current={guild.id === guildId ? "page" : undefined}
                >
                  <GuildIcon guildId={guild.id} name={guild.name} iconUrl={guild.iconUrl} size={28} />
                  <span className={styles.name}>{guild.name}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

/** One room. A press on the card opens it; its two buttons act on its own server only. */
function RoomCard({ guild, userId, selected }: { guild: GuildSummary; userId: string; selected: boolean }) {
  const player = usePlayer(guild.id, userId);
  const id = useId();
  const root = useRef<HTMLLIElement>(null);
  useFocusHandover(root);
  // No longer a server of theirs.
  if (player.status === "forbidden") return null;
  return (
    <li ref={root} className={styles.card} data-selected={selected || undefined} data-testid="room-card">
      <fieldset className={styles.group} aria-labelledby={id}>
        <Link
          className={styles.server}
          href={`/guilds/${guild.id}`}
          prefetch={false}
          aria-current={selected ? "page" : undefined}
        >
          <GuildIcon guildId={guild.id} name={guild.name} iconUrl={guild.iconUrl} size={28} />
          <span id={id} className={styles.name}>
            {guild.name}
          </span>
        </Link>
        {player.status === "failed" ? (
          <div className={styles.retry}>
            <LoadError onRetry={() => retryPlayer(guild.id, userId)}>โหลดสถานะเพลงไม่ได้</LoadError>
          </div>
        ) : player.status === "loading" ? (
          <Skeleton className={styles.loading} />
        ) : player.state ? (
          <RoomSong guildId={guild.id} state={player.state} permission={player.permission} />
        ) : null}
      </fieldset>
    </li>
  );
}

function RoomSong({ guildId, state, permission }: { guildId: string; state: PlayerState; permission: Permission }) {
  const { paused, message, run, togglePause, dismiss } = usePlayback(guildId, state);
  usePassingMessage(message, dismiss);
  const track = state.current;
  // It just ended: the list drops the card.
  if (!track) return null;
  return (
    <>
      <div className={styles.song}>
        <span className={styles.art} aria-hidden="true">
          <Cover className={styles.picture} size={44} artwork={track.artworkUrl} uri={track.uri} />
        </span>
        <div className={styles.text}>
          <p className={styles.track}>{track.title}</p>
          {message ? (
            <p role="alert" className={styles.message} data-testid="control-message">
              {message}
            </p>
          ) : permission.canControl ? (
            <p className={styles.meta}>
              {paused ? "พักไว้ · " : ""}
              {state.queue.length > 0 ? (
                <>
                  อีก <span className="num">{state.queue.length}</span> เพลงในคิว
                </>
              ) : (
                "ไม่มีเพลงต่อ"
              )}
            </p>
          ) : (
            <p className={styles.lock} data-testid="control-reason">
              <LockIcon />
              <span>{REASON_TH[permission.reason] ?? permission.reason}</span>
            </p>
          )}
        </div>
        {permission.canControl ? (
          <div className={styles.controls}>
            <PauseButton className={styles.button} paused={paused} onClick={togglePause} />
            <SkipButton className={styles.button} onClick={() => void run({ action: "skip" })} />
          </div>
        ) : null}
      </div>
      <Progress key={track.uri} className={styles.progress} state={state} />
    </>
  );
}
