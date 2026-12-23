"use client";

import { ArrowUp01Icon, Cancel01Icon, PlusSignIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { GuildSong, PlayerAction, Track } from "@narze/shared";
import { startTimes } from "@narze/shared/progress";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { LockReason, LoopButton, PauseButton, RestartButton, SkipButton, Volume } from "@/components/controls/parts";
import { Cover } from "@/components/cover";
import { thaiTime } from "@/lib/format";
import { guildSongs } from "@/lib/history";
import { keysOf } from "@/lib/queue-keys";
import { useFocusHandover } from "@/lib/use-focus-handover";
import { usePlayback } from "@/lib/use-playback";
import { FaceHead, Song } from "./face-parts";
import type { FaceProps } from "./faces";
import shared from "./phone-player.module.css";
import styles from "./timeline-face.module.css";

const LINE_END = {
  off: "คิวหมด",
  track: "วนเพลงนี้อยู่ คิวยังไม่ขยับ",
  queue: "จบแล้ววนใหม่ทั้งคิว",
} as const;

/** An answered move whose Queue never arrives (lost event) no longer holds back the next one. */
const MOVE_TIMEOUT_MS = 5_000;

/** The songs this server played before this one, oldest first; none when they cannot be read. */
function usePast(guildId: string, track: Track): GuildSong[] {
  const [past, setPast] = useState<GuildSong[]>([]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another song means the last one is past now
  useEffect(() => {
    let live = true;
    void guildSongs(guildId).then((page) => {
      if (live && page) setPast(page.songs.toReversed());
    });
    return () => {
      live = false;
    };
  }, [guildId, track.uri]);
  // The song playing now is saved as it starts, so it may be the last of them already.
  return past.at(-1)?.uri === track.uri ? past.slice(0, -1) : past;
}

/** The timeline (#198): what was played, now, and the Queue, each with its time. The keys stay under it. */
export default function TimelineFace({ guildId, player, state, track, before, after, onAdd }: FaceProps) {
  const { permission, voice } = player;
  const { canControl } = permission;
  const { paused, message, run, togglePause } = usePlayback(guildId, state);
  const past = usePast(guildId, track);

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
  const above = useRef(0);
  useLayoutEffect(() => {
    if (!box.current || !now.current) return;
    const moved = now.current.offsetTop - above.current;
    // Only then: writing scrollTop, even its own value, stops a smooth scroll halfway.
    if (moved) box.current.scrollTop += moved;
    above.current = now.current.offsetTop;
  });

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
      top: now.current?.offsetTop ?? 0,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
  };

  return (
    <div className={styles.timeline}>
      <FaceHead state={state} voice={voice} before={before} after={after} />
      <div ref={box} className={styles.scroll} data-own-scroll>
        <ol className={styles.line} aria-label="เส้นเวลา">
          {past.map((song) => (
            <li key={song.id} className={`${styles.row} ${styles.past}`} data-testid="timeline-past">
              <span className={`num ${styles.time}`}>{thaiTime(song.playedAt)}</span>
              <span className={styles.picture}>
                <Cover artwork={song.thumbnail} uri={song.uri} />
              </span>
              <Words title={song.title} by={song.requester?.name} author={song.author} />
            </li>
          ))}
          <li ref={now} className={styles.now} tabIndex={-1} aria-current="true">
            <span className={styles.time}>ตอนนี้</span>
            <div className={styles.playing}>
              <Song tall state={state} track={track} message={null} run={canControl ? run : undefined} />
              {canControl ? <Volume className={styles.volume} state={state} run={run} /> : null}
            </div>
          </li>
          {state.queue.map((song, i) => (
            <Upcoming
              key={keys[i]}
              song={song}
              index={i}
              time={paused ? "พักอยู่" : timeOf(times[i])}
              run={canControl ? run : undefined}
              onUp={() => void moveUp(i, song.uri)}
            />
          ))}
          <li className={`${styles.row} ${styles.end}`}>
            <span className={`num ${styles.time}`}>{timeOf(paused || state.loop !== "off" ? null : times.at(-1))}</span>
            <span className={styles.by}>{LINE_END[state.loop]}</span>
          </li>
        </ol>
      </div>
      {away ? (
        <button type="button" className={styles.back} onClick={back}>
          กลับไปที่ตอนนี้
        </button>
      ) : null}
      {message ? (
        <p role="alert" className={shared.message} data-testid="control-message">
          {message}
        </p>
      ) : null}
      <div className={`${shared.foot} ${styles.keys}`}>
        {canControl ? (
          <>
            <LoopButton className={shared.key} state={state} run={run} />
            <RestartButton className={shared.key} onClick={() => void run({ action: "previous" })} />
            <PauseButton paused={paused} onClick={togglePause} />
            <SkipButton className={shared.key} onClick={() => void run({ action: "skip" })} />
            <button
              type="button"
              className={shared.key}
              onClick={onAdd}
              aria-haspopup="dialog"
              aria-label="เพิ่มเพลง"
              title="เพิ่มเพลง"
            >
              <HugeiconsIcon icon={PlusSignIcon} size={20} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </>
        ) : (
          <LockReason className={shared.reason} permission={permission} testId="control-reason" />
        )}
      </div>
    </div>
  );
}

const timeOf = (at: number | null | undefined) => (typeof at === "number" ? thaiTime(at) : "–");

function Words({ title, by, author }: { title: string; by: string | undefined; author: string }) {
  return (
    <span className={styles.words}>
      <span className={styles.title}>{title}</span>
      <span className={styles.by}>{by ? `ขอโดย ${by}` : author}</span>
    </span>
  );
}

function Upcoming({
  song,
  index,
  time,
  run,
  onUp,
}: {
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
      leaving.closest("ol")?.querySelector<HTMLElement>('[aria-current="true"]')
    );
  });
  return (
    <li ref={row} className={styles.row} data-testid="timeline-next">
      <span className={`num ${styles.time}`}>{time}</span>
      <span className={styles.picture}>
        <Cover artwork={song.artworkUrl} uri={song.uri} />
      </span>
      <Words title={song.title} by={song.requester.name} author={song.author} />
      {run ? (
        <span className={styles.acts}>
          {/* Not `disabled` on the first, which would drop the focus of a song moved there. */}
          <button
            type="button"
            className={styles.act}
            data-act="up"
            aria-disabled={index === 0 || undefined}
            onClick={() => {
              if (index > 0) onUp();
            }}
            aria-label={`เลื่อน ${song.title} ขึ้น`}
            title="เลื่อนขึ้น"
          >
            <HugeiconsIcon icon={ArrowUp01Icon} size={20} strokeWidth={1.75} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={styles.act}
            data-act="remove"
            onClick={() => run({ action: "remove", index, uri: song.uri })}
            aria-label={`ลบ ${song.title} ออกจากคิว`}
            title="ลบออกจากคิว"
          >
            <HugeiconsIcon icon={Cancel01Icon} size={18} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </span>
      ) : null}
    </li>
  );
}
