"use client";

import { ArrowDown01Icon, Cancel01Icon, PlusSignIcon } from "@hugeicons/core-free-icons";
import type { PlayerAction, Track } from "@narze/shared";
import { startTimes } from "@narze/shared/progress";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { LockReason, LoopButton, PauseButton, RestartButton, SkipButton, Volume } from "@/components/controls/parts";
import { Cover } from "@/components/cover";
import { IconButton } from "@/components/icon";
import { Meta } from "@/components/now-playing/meta";
import { Seek } from "@/components/now-playing/seek";
import { SongPicture } from "@/components/playing-bar/song-picture";
import { thaiTime } from "@/lib/format";
import { keysOf } from "@/lib/queue-keys";
import { useFocusHandover } from "@/lib/use-focus-handover";
import { useGlide } from "@/lib/use-glide";
import { usePlayback } from "@/lib/use-playback";
import type { FaceProps } from "./faces";
import { AddAgain, usePast } from "./past-list";
import shared from "./phone-player.module.css";
import styles from "./timeline-face.module.css";

const LINE_END = {
  off: "คิวหมด",
  track: "วนเพลงนี้อยู่ คิวยังไม่ขยับ",
  queue: "จบแล้ววนใหม่ทั้งคิว",
} as const;

/** An answered move whose Queue never arrives (lost event) no longer holds back the next one. */
const MOVE_TIMEOUT_MS = 5_000;

/** What shows of the line above "now". */
const ABOVE = 12;

/** The timeline (#198): what was played, now, and the Queue, each with its time. The keys stay under it. */
export default function TimelineFace({ guildId, player, state, track, onAdd }: FaceProps) {
  const { permission } = player;
  const { canControl } = permission;
  const { paused, message, run, togglePause } = usePlayback(guildId, state);
  const { songs } = usePast(guildId, state);
  const past = Array.isArray(songs) ? songs.toReversed() : [];

  /**
   * The last move, until it is answered and the Queue it makes is here. A press before that would name the
   * place the song has just left, which the Bot refuses as if someone else had changed the Queue.
   */
  const moving = useRef<{ revision: number; answered: boolean } | null>(null);
  const moveUp = async (from: number, uri: string) => {
    const last = moving.current;
    if (last && !(last.answered && state.revision !== last.revision)) return;
    const move = { revision: state.revision, answered: false };
    moving.current = move;
    const ack = await run({ action: "move", from, to: from - 1, uri });
    move.answered = true;
    const free = () => {
      if (moving.current === move) moving.current = null;
    };
    if (ack.ok) setTimeout(free, MOVE_TIMEOUT_MS);
    else free();
  };

  const times = startTimes(state);
  const keys = keysOf(state.queue);
  const box = useRef<HTMLDivElement>(null);
  const now = useRef<HTMLLIElement>(null);

  // "Now" stays where the user has it when songs come or go above it, and starts at the top.
  const above = useRef(ABOVE);
  useLayoutEffect(() => {
    if (!box.current || !now.current) return;
    const moved = now.current.offsetTop - above.current;
    // Only then: writing scrollTop, even its own value, stops a smooth scroll halfway.
    if (moved) box.current.scrollTop += moved;
    above.current = now.current.offsetTop;
  });
  // After that, and among themselves: what came above them is not their own way.
  const upcoming = useRef<HTMLOListElement>(null);
  useGlide(upcoming, keys);

  const [away, setAway] = useState(false);
  useEffect(() => {
    if (!box.current || !now.current) return;
    const seen = new IntersectionObserver(([entry]) => setAway(!entry?.isIntersecting), { root: box.current });
    seen.observe(now.current);
    return () => seen.disconnect();
  }, []);
  const back = () => {
    // The button goes once "now" is back: focus goes there with the user.
    now.current?.focus({ preventScroll: true });
    box.current?.scrollTo({
      top: (now.current?.offsetTop ?? 0) - ABOVE,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
  };

  return (
    <div className={styles.timeline}>
      <div ref={box} className={styles.scroll} data-own-scroll>
        <ol className={styles.line} aria-label="เส้นเวลา">
          {past.map((song) => (
            <li key={song.id} className={styles.past} data-testid="timeline-past">
              <span className={`num ${styles.time}`}>{thaiTime(song.playedAt)}</span>
              <Cover artwork={song.thumbnail} uri={song.uri} />
              <Words title={song.title} by={song.requester?.name} author={song.author} />
              {canControl ? <AddAgain guildId={guildId} song={song} /> : null}
            </li>
          ))}
          <li ref={now} className={styles.now} tabIndex={-1} aria-current="true">
            <span className={styles.time}>ตอนนี้</span>
            <div className={styles.playing}>
              <SongPicture className={styles.art} size={302} track={track} />
              <Meta track={track} />
              <Seek
                key={track.uri}
                state={state}
                onSeek={canControl ? (positionMs) => run({ action: "seek", positionMs }) : undefined}
              />
              {canControl ? <Volume state={state} run={run} /> : null}
            </div>
          </li>
          <li className={styles.next}>
            <ol ref={upcoming} aria-label="ถัดไป">
              {state.queue.map((song, i) => (
                <Upcoming
                  key={keys[i]}
                  id={keys[i]}
                  song={song}
                  index={i}
                  time={paused ? "พักอยู่" : timeOf(times[i])}
                  run={canControl ? run : undefined}
                  onUp={() => void moveUp(i, song.uri)}
                />
              ))}
            </ol>
          </li>
          <li className={styles.end}>
            <span className={`num ${styles.time}`}>{paused || state.loop !== "off" ? "" : timeOf(times.at(-1))}</span>
            <span className="sub">{LINE_END[state.loop]}</span>
          </li>
        </ol>
      </div>
      {away ? (
        <div className={`enter ${styles.back}`}>
          <button type="button" className="btn slim ink" onClick={back}>
            กลับไปที่ตอนนี้
          </button>
        </div>
      ) : null}
      {message ? (
        <p role="alert" className={`enter ${shared.message} ${shared.inset}`} data-testid="control-message">
          {message}
        </p>
      ) : null}
      <div className={`${shared.foot} ${styles.keys}`}>
        {canControl ? (
          <>
            <LoopButton state={state} run={run} />
            <RestartButton onClick={() => void run({ action: "previous" })} />
            <PauseButton icon={24} paused={paused} onClick={togglePause} />
            <SkipButton onClick={() => void run({ action: "skip" })} />
            <IconButton icon={PlusSignIcon} label="เพิ่มเพลง" onClick={onAdd} aria-haspopup="dialog" />
          </>
        ) : (
          <LockReason permission={permission} testId="control-reason" />
        )}
      </div>
    </div>
  );
}

const timeOf = (at: number | null | undefined) => (typeof at === "number" ? thaiTime(at) : "–");

function Words({ title, by, author }: { title: string; by: string | undefined; author: string }) {
  return (
    <span className="tx">
      <b>{title}</b>
      <small>{by ? `ขอโดย ${by}` : author}</small>
    </span>
  );
}

function Upcoming({
  id,
  song,
  index,
  time,
  run,
  onUp,
}: {
  id: string | undefined;
  song: Track;
  index: number;
  time: string;
  /** Without Control Permission there is nothing to press. */
  run?: (command: PlayerAction) => unknown;
  onUp: () => void;
}) {
  const row = useRef<HTMLLIElement>(null);
  // Removed, or its turn came: the same button of the row that takes its place gets the focus.
  useFocusHandover(row, (leaving) => {
    const act = (document.activeElement as HTMLElement | null)?.dataset.act;
    const beside = [leaving.nextElementSibling, leaving.previousElementSibling];
    return (
      beside.map((el) => el?.querySelector<HTMLElement>(`[data-act="${act}"]`)).find(Boolean) ??
      leaving.closest("[data-own-scroll]")?.querySelector<HTMLElement>('[aria-current="true"]')
    );
  });
  return (
    <li ref={row} data-key={id} data-testid="timeline-next">
      <span className={`num ${styles.time}`}>{time}</span>
      <Cover artwork={song.artworkUrl} uri={song.uri} />
      <Words title={song.title} by={song.requester.name} author={song.author} />
      {run ? (
        <>
          {/* Not `disabled` on the first, which would drop the focus of a song moved there. */}
          <IconButton
            icon={ArrowDown01Icon}
            className={styles.up}
            label={`เลื่อน ${song.title} ขึ้น`}
            title="เลื่อนขึ้น"
            data-act="up"
            aria-disabled={index === 0 || undefined}
            onClick={() => {
              if (index > 0) onUp();
            }}
          />
          <IconButton
            icon={Cancel01Icon}
            size={18}
            label={`ลบ ${song.title} ออกจากคิว`}
            title="ลบออกจากคิว"
            data-act="remove"
            onClick={() => run({ action: "remove", index, uri: song.uri })}
          />
        </>
      ) : null}
    </li>
  );
}
