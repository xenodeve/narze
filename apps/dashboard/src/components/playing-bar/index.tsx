"use client";

import type { PlayerState, Track } from "@narze/shared";
import Link from "next/link";
import { type ReactNode, useLayoutEffect, useRef } from "react";
import { LockReason, PauseButton, SkipButton, Transport, Volume } from "@/components/controls/parts";
import { Cover } from "@/components/cover";
import { LikeButton, libraryTrack } from "@/components/like-button";
import { Hair, Seek } from "@/components/now-playing/seek";
import { useFocusHandover } from "@/lib/use-focus-handover";
import { usePassingMessage, usePlayback } from "@/lib/use-playback";
import type { Permission } from "@/lib/use-player";
import styles from "./playing-bar.module.css";

interface BarProps {
  guildId: string;
  state: PlayerState;
  track: Track;
  permission: Permission;
  /** It comes while the page is looked at, so it rises from the edge. */
  fresh: boolean;
  /** The music ended: it goes, and nothing makes room for it any more. */
  leaving: boolean;
}

/** The picture and the words; a press anywhere on them is a press on `open`, which holds the title. */
function Song({ track, open, children }: { track: Track; open: ReactNode; children: ReactNode }) {
  return (
    <div className={`hit ${styles.song}`}>
      <Cover artwork={track.artworkUrl} uri={track.uri} />
      <div className="tx">
        <b>{open}</b>
        {children}
      </div>
    </div>
  );
}

const Said = ({ children }: { children: ReactNode }) => (
  <p role="alert" className={styles.said} data-testid="control-message">
    {children}
  </p>
);

/**
 * The song playing in the Current Guild with all its controls, along the bottom of every page of a wide
 * screen but its own (#187, DESIGN.md §4). Without Control Permission the reason is there instead of the
 * buttons.
 */
export function NowBar({ guildId, state, track, permission, fresh, leaving }: BarProps) {
  const playback = usePlayback(guildId, state);
  const { message, run, dismiss } = playback;
  usePassingMessage(message, dismiss);
  const root = useRef<HTMLElement>(null);
  useFocusHandover(root);
  // It is as high as what is in it, and less without the buttons.
  useLayoutEffect(() => {
    const bar = root.current;
    if (!bar) return;
    const { style } = document.documentElement;
    const observer = new ResizeObserver(() => style.setProperty("--bar-h", `${bar.getBoundingClientRect().height}px`));
    observer.observe(bar, { box: "border-box" });
    return () => {
      observer.disconnect();
      style.removeProperty("--bar-h");
    };
  }, []);
  const { canControl } = permission;
  return (
    <section
      ref={root}
      className={styles.now}
      aria-label="เพลงที่กำลังเล่น"
      inert={leaving}
      data-playing-bar={!leaving || undefined}
      data-enter={(fresh && !leaving) || undefined}
      data-leaving={leaving || undefined}
      data-testid="playing-bar"
    >
      <div className={styles.strip}>
        <Song
          track={track}
          open={
            // Not prefetched: it is on every page, and the song page is the heaviest (#140).
            <Link className={styles.open} href={`/guilds/${guildId}`} prefetch={false}>
              <span className="sr-only">เปิดหน้าเพลง </span>
              {track.title}
            </Link>
          }
        >
          {message ? <Said>{message}</Said> : <small>{track.author || "ไม่ทราบชื่อศิลปิน"}</small>}
        </Song>
        <LikeButton track={libraryTrack(track)} />
      </div>
      <div className={styles.mid}>
        {canControl ? (
          <Transport state={state} playback={playback} size="md" />
        ) : (
          <LockReason className={styles.lock} permission={permission} testId="control-reason" />
        )}
        <Seek
          key={track.uri}
          state={state}
          onSeek={canControl ? (positionMs) => run({ action: "seek", positionMs }) : undefined}
        />
      </div>
      {canControl ? <Volume state={state} run={run} /> : null}
    </section>
  );
}

/**
 * A phone's player, folded (#188): the song, pause and skip above the bottom menu, and how far it is along
 * its lower edge. A press on the song unfolds the player over the page, which also says why there is no
 * pause and skip without Control Permission.
 */
export function Mini({
  guildId,
  state,
  track,
  permission,
  fresh,
  leaving,
  covered,
  onUnfold,
}: BarProps & {
  /** The player lies over the bar: nothing in it can be reached. */
  covered: boolean;
  onUnfold: () => void;
}) {
  const { paused, message, run, togglePause, dismiss } = usePlayback(guildId, state);
  usePassingMessage(message, dismiss);
  const root = useRef<HTMLElement>(null);
  useFocusHandover(root);
  return (
    <section
      ref={root}
      className={styles.mini}
      aria-label="เพลงที่กำลังเล่น"
      inert={covered}
      data-mini
      data-playing-bar={!leaving || undefined}
      data-enter={(fresh && !leaving) || undefined}
      data-leaving={leaving || undefined}
      data-testid="playing-bar"
    >
      <Song
        track={track}
        open={
          <button type="button" className={styles.open} onClick={onUnfold} data-unfold>
            <span className="sr-only">เปิดหน้าเพลง </span>
            {track.title}
          </button>
        }
      >
        {message ? <Said>{message}</Said> : <small>{track.author || "ไม่ทราบชื่อศิลปิน"}</small>}
      </Song>
      {permission.canControl ? (
        <>
          <PauseButton size="sm" paused={paused} onClick={togglePause} />
          <SkipButton onClick={() => void run({ action: "skip" })} />
        </>
      ) : null}
      <Hair key={track.uri} state={state} />
    </section>
  );
}
