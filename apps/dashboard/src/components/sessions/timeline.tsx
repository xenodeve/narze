"use client";

import { PlusSignIcon } from "@hugeicons/core-free-icons";
import { byDay, type GuildSong, type Track } from "@narze/shared";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Thinking } from "@/components/catalog/thinking";
import { Artwork, Cover, useCover } from "@/components/cover";
import { IconButton } from "@/components/icon";
import { LoadError } from "@/components/load-error";
import { Idle } from "@/components/now-playing/idle";
import { Meta } from "@/components/now-playing/meta";
import { type PlayTarget, SelectServer } from "@/components/select-server";
import { setCurrentGuild, useCurrentGuild } from "@/lib/current-guild";
import { thaiDate, thaiTime } from "@/lib/format";
import { useUserId } from "@/lib/session";
import { useGuildSettings } from "@/lib/settings";
import { useFade } from "@/lib/use-fade";
import { useFocusHandover } from "@/lib/use-focus-handover";
import { playOf, useGuildSongs } from "@/lib/use-guild-songs";
import { retryGuilds } from "@/lib/use-guilds";
import { usePageGlide } from "@/lib/use-page-glide";
import { usePlayer } from "@/lib/use-player";
import { useWide } from "@/lib/use-wide";
import styles from "./timeline.module.css";

type Play = (target: PlayTarget) => void;

/** The Current Guild's side of History (#197): the songs played there, for any of its members. */
export function GuildTimeline({ play }: { play: Play }) {
  const userId = useUserId();
  const current = useCurrentGuild(userId);
  if (current.status === "loading") return <Thinking label="กำลังโหลดประวัติ" />;
  if (current.status === "failed") {
    return <LoadError onRetry={() => retryGuilds(userId)}>โหลดรายชื่อเซิร์ฟเวอร์ไม่ได้</LoadError>;
  }
  if (!current.guild) return <NoGuild />;
  // Another Guild is another timeline: nothing of the last one stays, nor lands late.
  return <Timeline key={current.guild.id} guildId={current.guild.id} userId={userId} play={play} />;
}

/** No Current Guild yet, or no longer in it: says so, and lets one be chosen here. */
function NoGuild() {
  const [open, setOpen] = useState(false);
  // It leaves, dialog and all, with the choice.
  const root = useRef<HTMLDivElement>(null);
  useFocusHandover(root);
  return (
    <div ref={root} className={styles.none}>
      <p className="sub">ยังไม่ได้เลือกเซิร์ฟเวอร์ เลือกแล้วจะเห็นเพลงที่เคยเล่นในนั้น</p>
      <button type="button" className="btn" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        เลือกเซิร์ฟเวอร์
      </button>
      <SelectServer
        open={open}
        onPick={(picked) => {
          setOpen(false);
          setCurrentGuild(picked.id);
        }}
        onClose={() => setOpen(false)}
      />
    </div>
  );
}

/** Draws again when the day changes, so "วันนี้" does not stay on yesterday's songs. */
function useMidnight(): void {
  const [days, setDays] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: each midnight sets the timer for the next one
  useEffect(() => {
    const midnight = new Date();
    midnight.setHours(24, 0, 0, 0);
    const timer = setTimeout(() => setDays((n) => n + 1), midnight.getTime() - Date.now());
    return () => clearTimeout(timer);
  }, [days]);
}

const DAY = { today: "วันนี้", yesterday: "เมื่อวาน" };

function Timeline({ guildId, userId, play }: { guildId: string; userId: string; play: Play }) {
  const wide = useWide();
  const player = usePlayer(guildId, userId);
  const playing = player.status === "ready" ? (player.state?.current ?? null) : null;
  const locked = player.status === "ready" && !player.permission.canControl;
  const { songs, retry, older, loadOlder } = useGuildSongs(
    guildId,
    player.status === "ready" ? playOf(player.state) : undefined,
  );
  useMidnight();

  if (songs === null || player.status === "loading") return <Thinking label="กำลังโหลดประวัติ" />;
  // A phone has the playing bar for this. Not where the player could not be read: nothing says then that nothing plays.
  const card =
    !wide || player.status !== "ready" ? null : (
      <Now playing={playing !== null}>
        {playing ? <Card track={playing} /> : <Quiet guildId={guildId} locked={locked} />}
      </Now>
    );
  if (songs === "failed") {
    return (
      <>
        {card}
        <LoadError onRetry={retry}>โหลดประวัติไม่ได้</LoadError>
      </>
    );
  }
  // The newest play is the one that plays now. History keeps no name for a play, so it is known by its address.
  const past = playing && songs.songs[0]?.uri === playing.uri ? songs.songs.slice(1) : songs.songs;
  return (
    <Line now={playing?.uri} card={card} songs={past} wide={wide} play={locked ? null : play}>
      {songs.next !== null ? (
        <Older state={older} load={loadOlder} />
      ) : (
        <p className="empty">
          {past.length > 0
            ? "ครบแล้ว ไม่มีเพลงเก่ากว่านี้"
            : playing
              ? "ยังไม่มีเพลงก่อนหน้านี้"
              : "ยังไม่มีเพลงในประวัติ พอบอทเล่นเพลง เพลงจะขึ้นที่นี่ ยกเว้นเพลงในห้องเสียงที่สมาชิกบางคนมองไม่เห็น"}
        </p>
      )}
    </Line>
  );
}

/** What was played, by day, under what plays now. `children` end it. */
function Line({
  now = "",
  card,
  songs,
  wide,
  play,
  children,
}: {
  /** The song in the card: with another one it may be taller, which moves the rows too. */
  now?: string;
  card: ReactNode;
  songs: GuildSong[];
  wide: boolean;
  play: Play | null;
  children: ReactNode;
}) {
  const days = byDay(songs, Date.now());
  const line = useRef<HTMLDivElement>(null);
  usePageGlide(line, [now, ...days.flatMap((day) => [day.key, ...day.songs.map((song) => song.id)])]);
  return (
    <div ref={line} className={`${styles.line} enter`}>
      {card}
      {days.map((day) => (
        <section key={day.key} aria-labelledby={`day-${day.key}`} data-testid="timeline-day">
          <h2 id={`day-${day.key}`} className={`lead ${styles.day}`} data-ago={day.ago} data-key={day.key}>
            {day.ago ? DAY[day.ago] : thaiDate(day.songs[0]?.playedAt ?? 0)}
          </h2>
          <ol>
            {day.songs.map((song) => (
              <Row key={song.id} song={song} wide={wide} play={play} />
            ))}
          </ol>
        </section>
      ))}
      <div data-key="end">{children}</div>
    </div>
  );
}

function Card({ track }: { track: Track }) {
  const [picture, fail] = useCover(track.artworkUrl, track.uri);
  return (
    <div className={styles.card}>
      <Artwork className={styles.art} picture={picture} fail={fail} testId="cover" />
      <Meta track={track} heading="h3" />
    </div>
  );
}

/** The Bot at rest, in this server's outfit. */
function Quiet({ guildId, locked }: { guildId: string; locked: boolean }) {
  const [settings] = useGuildSettings(guildId);
  return (
    <Idle
      outfit={settings.status === "ready" ? settings.view.settings.avatar : undefined}
      locked={locked}
      heading="h3"
    />
  );
}

/** The top of the line: the song playing now, large, or that there is none. It is controlled from the playing bar. */
function Now({ playing, children }: { playing: boolean; children: ReactNode }) {
  const root = useRef<HTMLElement>(null);
  useFocusHandover(root);
  const box = useFade<HTMLDivElement>(playing);
  return (
    <section ref={root} className={styles.now} aria-labelledby="timeline-now" data-testid="timeline-now">
      <h2 id="timeline-now" className={styles.nowLabel}>
        ตอนนี้
      </h2>
      <div ref={box} className={styles.what}>
        {children}
      </div>
    </section>
  );
}

/**
 * One play. A wide screen has the line: the time in front and the cover on it. A phone has a row like any
 * other list's, with the time under the title. `play` is null for a user who may only watch.
 */
function Row({ song, wide, play }: { song: GuildSong; wide: boolean; play: Play | null }) {
  // Added again and playing at once, it moves up into the card.
  const root = useRef<HTMLLIElement>(null);
  useFocusHandover(root);
  const time = (
    <time className={wide ? "num" : undefined} dateTime={new Date(song.playedAt).toISOString()}>
      {thaiTime(song.playedAt)}
    </time>
  );
  // No name when that person turned sharing off.
  const who = song.requester ? `ขอโดย ${song.requester.name}` : song.author || "ไม่ทราบชื่อศิลปิน";
  const words = (
    <span className="tx">
      <b>{song.title}</b>
      <small>
        {wide ? null : <>{time}, </>}
        {who}
      </small>
    </span>
  );
  const cover = <Cover artwork={song.thumbnail} uri={song.uri} />;
  return (
    <li ref={root} className={wide ? styles.row : "row"} data-key={song.id} data-testid="timeline-song">
      {wide ? (
        <>
          {time}
          {cover}
          {words}
        </>
      ) : (
        <span className="hit">
          {cover}
          {words}
        </span>
      )}
      {play ? (
        <IconButton
          icon={PlusSignIcon}
          line={!wide}
          label={`เพิ่ม ${song.title} ต่อคิว`}
          title="เพิ่มต่อคิว"
          onClick={() => play({ title: song.title, query: song.uri })}
        />
      ) : null}
    </li>
  );
}

/** Older songs come by themselves as the end draws near; the button is for when they do not. */
function Older({ state, load }: { state: "idle" | "loading" | "failed"; load: () => Promise<void> }) {
  const root = useRef<HTMLDivElement>(null);
  useFocusHandover(root);
  useEffect(() => {
    // Not after a failure: only the button tries again. Watched anew after each page, since an end that
    // is still near is not a change the observer would tell of.
    if (!root.current || state !== "idle") return;
    const watch = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) void load();
      },
      { rootMargin: "600px 0px" },
    );
    watch.observe(root.current);
    return () => watch.disconnect();
  }, [state, load]);
  return (
    <div ref={root} className={styles.older}>
      {state === "failed" ? (
        <p role="alert" className="empty">
          โหลดเพลงเก่าไม่ได้
        </p>
      ) : null}
      <button type="button" className="btn slim" onClick={() => void load()}>
        {state === "loading" ? "กำลังโหลด" : state === "failed" ? "ลองอีกครั้ง" : "ดูเพลงเก่ากว่านี้"}
      </button>
    </div>
  );
}
