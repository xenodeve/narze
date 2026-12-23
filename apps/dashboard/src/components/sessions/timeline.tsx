"use client";

import { byDay, type GuildSong, type Track } from "@narze/shared";
import { useEffect, useRef, useState } from "react";
import { AddButton } from "@/components/catalog";
import { Thinking } from "@/components/catalog/thinking";
import { Cover } from "@/components/cover";
import { LikeButton, libraryTrack } from "@/components/like-button";
import { LoadError } from "@/components/load-error";
import { type PlayTarget, SelectServer } from "@/components/select-server";
import { setCurrentGuild, useCurrentGuild } from "@/lib/current-guild";
import { thaiDate, thaiTime } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useFocusHandover } from "@/lib/use-focus-handover";
import { useGuildSongs } from "@/lib/use-guild-songs";
import { retryGuilds } from "@/lib/use-guilds";
import { usePlayer } from "@/lib/use-player";
import { useWide } from "@/lib/use-wide";
import styles from "./timeline.module.css";

type Play = (target: PlayTarget) => void;

/** The Current Guild's side of History (#197): the songs played there, for any of its members. */
export function GuildTimeline({ play }: { play: Play }) {
  const session = useSession();
  const userId = session.status === "signed-in" ? session.userId : "";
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
      <p className={styles.note}>ยังไม่ได้เลือกเซิร์ฟเวอร์ เลือกแล้วจะเห็นเพลงที่เคยเล่นในนั้น</p>
      <button type="button" className={styles.button} aria-haspopup="dialog" onClick={() => setOpen(true)}>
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
  const { songs, retry, older, loadOlder } = useGuildSongs(
    guildId,
    player.status === "ready" ? (playing?.uri ?? "") : undefined,
  );
  useMidnight();

  // A phone has the playing bar for this. What is next is in the Queue beside the page.
  const now = wide ? playing : null;
  if (songs === null || (wide && player.status === "loading")) return <Thinking label="กำลังโหลดประวัติ" />;
  const card = now ? <NowCard track={now} /> : null;
  if (songs === "failed") {
    return (
      <>
        {card}
        <LoadError onRetry={retry}>โหลดประวัติไม่ได้</LoadError>
      </>
    );
  }
  // The newest play is the one in the card. Player State does not name a play, so it is known by its address.
  const past = now && songs.songs[0]?.uri === now.uri ? songs.songs.slice(1) : songs.songs;
  return (
    <>
      {card}
      {byDay(past, Date.now()).map((day) => (
        <section key={day.key} aria-labelledby={`day-${day.key}`} data-testid="timeline-day">
          <h2 id={`day-${day.key}`} className={styles.day}>
            {day.ago ? DAY[day.ago] : thaiDate(day.songs[0]?.playedAt ?? 0)}
          </h2>
          <ol className={styles.line}>
            {day.songs.map((song) => (
              <Row key={song.id} song={song} play={play} />
            ))}
          </ol>
        </section>
      ))}
      {songs.next !== null ? (
        <Older state={older} load={loadOlder} />
      ) : past.length > 0 ? (
        <p className={styles.note}>ครบแล้ว ไม่มีเพลงเก่ากว่านี้</p>
      ) : now ? (
        <p className={styles.note}>ยังไม่มีเพลงก่อนหน้านี้</p>
      ) : (
        <p className={styles.note}>ยังไม่มีเพลงในประวัติ พอบอทเล่นเพลง เพลงจะขึ้นที่นี่ ยกเว้นเพลงในห้องเสียงที่สมาชิกบางคนมองไม่เห็น</p>
      )}
    </>
  );
}

const by = (author: string, person: string | undefined) =>
  `${author || "ไม่ทราบชื่อศิลปิน"}${person ? ` · ขอโดย ${person}` : ""}`;

/** The song playing now, large, at the top of the line. It is controlled from the playing bar. */
function NowCard({ track }: { track: Track }) {
  const root = useRef<HTMLElement>(null);
  useFocusHandover(root);
  return (
    <section ref={root} className={styles.now} aria-labelledby="timeline-now" data-testid="timeline-now">
      <h2 id="timeline-now" className={styles.nowLabel}>
        ตอนนี้
      </h2>
      <div className={styles.card}>
        <Cover className={styles.art} size={460} artwork={track.artworkUrl} uri={track.uri} />
        <div className={styles.about}>
          <div className={styles.text}>
            <h3 className={styles.nowTitle}>{track.title}</h3>
            <p className={styles.meta}>{by(track.author, track.requester.name)}</p>
          </div>
          <LikeButton track={libraryTrack(track)} />
        </div>
      </div>
    </section>
  );
}

function Row({ song, play }: { song: GuildSong; play: Play }) {
  // Added again and playing at once, it moves up into the card.
  const root = useRef<HTMLLIElement>(null);
  useFocusHandover(root);
  return (
    <li ref={root} className={styles.row} data-testid="timeline-song">
      <time className={`mono num ${styles.time}`} dateTime={new Date(song.playedAt).toISOString()}>
        {thaiTime(song.playedAt)}
      </time>
      <Cover className={styles.picture} artwork={song.thumbnail} uri={song.uri} />
      <span className={styles.text}>
        <span className={styles.title}>{song.title}</span>
        {/* No name when that person turned sharing off. */}
        <span className={styles.meta}>{by(song.author, song.requester?.name)}</span>
      </span>
      <AddButton title={song.title} onClick={() => play({ title: song.title, query: song.uri })} />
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
        <p role="alert" className={styles.note}>
          โหลดเพลงเก่าไม่ได้
        </p>
      ) : null}
      <button type="button" className={styles.button} onClick={() => void load()}>
        {state === "loading" ? "กำลังโหลด" : state === "failed" ? "ลองอีกครั้ง" : "ดูเพลงเก่ากว่านี้"}
      </button>
    </div>
  );
}
