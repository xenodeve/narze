"use client";

import type { GuildSummary, PlayerState } from "@narze/shared";
import Link from "next/link";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { LockReason, PauseButton, SkipButton } from "@/components/controls/parts";
import { Cover } from "@/components/cover";
import { Finder } from "@/components/finder";
import { GuildIcon } from "@/components/guild-icon";
import { LoadError } from "@/components/load-error";
import { NowPlaying } from "@/components/now-playing";
import { Hair } from "@/components/now-playing/seek";
import { Often } from "@/components/often";
import { QueuePanel } from "@/components/queue-panel";
import { Skeleton, SkeletonRows } from "@/components/skeleton";
import { Tabs } from "@/components/tabs";
import { play } from "@/lib/slide";
import { useFocusHandover } from "@/lib/use-focus-handover";
import { retryGuilds, useGuilds } from "@/lib/use-guilds";
import { usePassingMessage, usePlayback } from "@/lib/use-playback";
import { type Permission, type PlayerView, retryPlayer, usePlayer } from "@/lib/use-player";
import { retryPlayingGuilds, usePlayingGuilds } from "@/lib/use-playing-guilds";
import styles from "./layouts.module.css";

/**
 * All rooms (#199, DESIGN.md §4): every server of the user's, those with a song first, each with its own
 * pause and skip. With `guildId`, that server's song and Queue are beside the list.
 */
export function Rooms({ userId, guildId }: { userId: string; guildId?: string }) {
  const picked = guildId !== undefined;
  return (
    <div className={picked ? styles.rooms : undefined} data-testid="rooms">
      <div className={styles.column}>
        {picked ? null : <h1 className="ptitle">รวมห้อง</h1>}
        <RoomList userId={userId} guildId={guildId} />
      </div>
      {picked ? <PickedRoom key={guildId} guildId={guildId} userId={userId} /> : null}
    </div>
  );
}

function PickedRoom({ guildId, userId }: { guildId: string; userId: string }) {
  const player = usePlayer(guildId, userId);
  const guilds = useGuilds(userId);
  const name = guilds.status === "ready" ? guilds.guilds.find((g) => g.id === guildId)?.name : undefined;
  return (
    <div className={styles.column}>
      {name ? <h2 className="ptitle">{name}</h2> : null}
      <NowPlaying guildId={guildId} userId={userId} layout="rooms" />
      {player.status === "ready" ? <Under guildId={guildId} player={player} /> : null}
    </div>
  );
}

/** The Queue, or adding songs: what an empty room opens on. */
function Under({ guildId, player }: { guildId: string; player: Extract<PlayerView, { status: "ready" }> }) {
  const { state, permission } = player;
  const [picked, setPicked] = useState<"queue" | "add" | null>(null);
  const idle = !state?.current;
  // A song that starts brings the Queue back, unless they are choosing the next one.
  const tab = picked ?? (idle ? "add" : "queue");
  // It mounts the first time it is shown, then stays: switching back keeps what was typed.
  const [opened, setOpened] = useState(tab === "add");
  useEffect(() => {
    if (tab === "add") setOpened(true);
  }, [tab]);
  const locked = !permission.canControl;
  return (
    <aside className={styles.under} aria-label="คิวเพลง">
      <Tabs
        label="คิวหรือเพิ่มเพลง"
        value={tab}
        onChange={setPicked}
        className={styles.tabs}
        items={[
          { value: "queue", label: `คิว ${state?.queue.length ?? 0}` },
          { value: "add", label: "เพิ่มเพลง" },
        ]}
      />
      <div className="enter" hidden={tab !== "queue"}>
        <QueuePanel guildId={guildId} player={player} />
      </div>
      {opened || tab === "add" ? (
        <div className={`${styles.stack} enter`} hidden={tab !== "add"}>
          <Finder
            guildId={guildId}
            label="ค้นหาเพลงหรือวางลิงก์"
            locked={locked}
            under={locked ? <LockReason permission={permission} /> : null}
          >
            <Often guildId={guildId} />
          </Finder>
        </div>
      ) : null}
    </aside>
  );
}

function RoomList({ userId, guildId }: { userId: string; guildId?: string }) {
  const guilds = useGuilds(userId);
  const playing = usePlayingGuilds(userId);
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
    return <p className="empty enter">ยังไม่มีเซิร์ฟเวอร์ที่คุณกับบอทอยู่ด้วยกัน</p>;
  }
  // In the order of the server list, so a card stays where it is when another room starts.
  const busy = guilds.guilds.filter((g) => playing.ids.has(g.id));
  const idle = guilds.guilds.filter((g) => !playing.ids.has(g.id));
  return <Cards busy={busy} idle={idle} userId={userId} guildId={guildId} />;
}

interface CardsProps {
  busy: GuildSummary[];
  idle: GuildSummary[];
  userId: string;
  guildId?: string;
}
function Cards({ busy, idle, userId, guildId }: CardsProps) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  /** The cards of the last render: one that joined a list since fades in, and the others stay put (#208). */
  const known = useRef<Element[] | null>(null);
  useLayoutEffect(() => {
    const cards = [...(box.current?.querySelectorAll("li") ?? [])];
    for (const card of cards) if (known.current?.includes(card) === false) play(card, { opacity: 0 }, 160);
    known.current = cards;
  });
  return (
    <div ref={box} className="enter">
      <h3 id={`${id}-busy`} className="lead">
        กำลังเล่น {busy.length} ห้อง
      </h3>
      {busy.length === 0 ? (
        <p className="empty">ตอนนี้ยังไม่มีห้องไหนเปิดเพลง เลือกเซิร์ฟเวอร์แล้วเพิ่มเพลงแรกได้เลย</p>
      ) : (
        <ul aria-labelledby={`${id}-busy`}>
          {busy.map((guild) => (
            <PlayingRoom key={guild.id} guild={guild} userId={userId} selected={guild.id === guildId} />
          ))}
        </ul>
      )}
      {idle.length > 0 ? (
        <>
          <h3 id={`${id}-idle`} className="lead">
            ยังว่าง
          </h3>
          <ul aria-labelledby={`${id}-idle`}>
            {idle.map((guild) => (
              <li key={guild.id} className={styles.card} data-selected={guild.id === guildId || undefined}>
                <Room guild={guild} selected={guild.id === guildId}>
                  <small className="sub">{guild.badge === "view-only" ? "ว่าง ดูได้อย่างเดียว" : "ว่าง เปิดเพลงได้เลย"}</small>
                </Room>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}

/** A server's name with what is under it, which together open the server. */
function Room({ guild, selected, children }: { guild: GuildSummary; selected: boolean; children: React.ReactNode }) {
  return (
    <Link
      className={styles.open}
      href={`/guilds/${guild.id}`}
      prefetch={false}
      aria-current={selected ? "page" : undefined}
    >
      <span className={styles.name}>
        <GuildIcon guildId={guild.id} name={guild.name} iconUrl={guild.iconUrl} size={28} />
        <b>{guild.name}</b>
      </span>
      {children}
    </Link>
  );
}

/** A room with a song. Its two buttons act on its own server only. */
function PlayingRoom({ guild, userId, selected }: { guild: GuildSummary; userId: string; selected: boolean }) {
  const player = usePlayer(guild.id, userId);
  const root = useRef<HTMLLIElement>(null);
  useFocusHandover(root);
  // No longer a server of theirs.
  if (player.status === "forbidden") return null;
  return (
    <li ref={root} className={styles.card} data-selected={selected || undefined} data-testid="room-card">
      {player.status === "ready" && player.state?.current ? (
        <RoomSong guild={guild} selected={selected} state={player.state} permission={player.permission} />
      ) : (
        <>
          <Room guild={guild} selected={selected}>
            {player.status === "loading" ? <Skeleton className={styles.waiting} /> : null}
          </Room>
          {player.status === "failed" ? (
            <LoadError onRetry={() => retryPlayer(guild.id, userId)}>โหลดสถานะเพลงไม่ได้</LoadError>
          ) : null}
        </>
      )}
    </li>
  );
}

function RoomSong({
  guild,
  selected,
  state,
  permission,
}: {
  guild: GuildSummary;
  selected: boolean;
  state: PlayerState;
  permission: Permission;
}) {
  const { paused, message, run, togglePause, dismiss } = usePlayback(guild.id, state);
  usePassingMessage(message, dismiss);
  const track = state.current;
  // It just ended: the list drops the card.
  if (!track) return null;
  return (
    <>
      <Room guild={guild} selected={selected}>
        <span className={`${styles.song} enter`}>
          <Cover artwork={track.artworkUrl} uri={track.uri} />
          <span className="tx">
            <b>{track.title}</b>
            {message ? (
              <small role="alert" className={styles.message} data-testid="control-message">
                {message}
              </small>
            ) : (
              <small>{permission.canControl ? `อีก ${state.queue.length} เพลงในคิว` : "ดูได้อย่างเดียว"}</small>
            )}
          </span>
        </span>
      </Room>
      {permission.canControl ? (
        <fieldset className={styles.keys} aria-label={guild.name}>
          <PauseButton size="md" icon={20} paused={paused} onClick={togglePause} />
          <SkipButton onClick={() => void run({ action: "skip" })} />
        </fieldset>
      ) : null}
      <Hair key={track.uri} state={state} />
    </>
  );
}
