"use client";

import type { PlayerState, Track } from "@narze/shared";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { LockIcon, PauseButton, SkipButton, Volume } from "@/components/controls/parts";
import { Progress } from "@/components/now-playing/progress";
import { REASON_TH } from "@/lib/control";
import { useFocusHandover } from "@/lib/use-focus-handover";
import { usePlayback } from "@/lib/use-playback";
import type { Permission } from "@/lib/use-player";
import styles from "./playing-bar.module.css";

/** Long enough to read why a command failed; then the artist is back. */
const MESSAGE_MS = 5000;

/**
 * The song playing in the Current Guild, on every page but its own (#187, DESIGN.md §4). A press on
 * the song opens its page, or on a phone unfolds the player over this one (`onUnfold`, #188). Without Control Permission the reason is there instead of the buttons.
 */
export function PlayingBar({
  guildId,
  state,
  track,
  permission,
  covered,
  onUnfold,
}: {
  guildId: string;
  state: PlayerState;
  track: Track;
  permission: Permission;
  /** The player lies over the bar: nothing in it can be reached. */
  covered?: boolean;
  onUnfold?: () => void;
}) {
  const { paused, message, run, togglePause, dismiss } = usePlayback(guildId, state);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(dismiss, MESSAGE_MS);
    return () => clearTimeout(timer);
  }, [message, dismiss]);

  const root = useRef<HTMLElement>(null);
  useFocusHandover(root);

  return (
    <section
      ref={root}
      className={styles.bar}
      aria-label="เพลงที่กำลังเล่น"
      inert={covered}
      data-playing-bar
      data-locked={permission.canControl ? undefined : ""}
      data-testid="playing-bar"
    >
      <div className={styles.song}>
        <span className={styles.art} aria-hidden="true">
          {track.artworkUrl ? (
            // biome-ignore lint/performance/noImgElement: 48px cover from YouTube/Spotify CDNs
            <img src={track.artworkUrl} alt="" width={48} height={48} />
          ) : (
            (Array.from(track.title)[0] ?? "♪")
          )}
        </span>
        <div className={styles.text}>
          {onUnfold ? (
            <button type="button" className={styles.title} onClick={onUnfold} data-unfold>
              <span className="sr-only">เปิดหน้าเพลง </span>
              {track.title}
            </button>
          ) : (
            // Not prefetched: it is on every page, and the song page is the heaviest (#140).
            <Link className={styles.title} href={`/guilds/${guildId}`} prefetch={false}>
              <span className="sr-only">เปิดหน้าเพลง </span>
              {track.title}
            </Link>
          )}
          {message ? (
            <p role="alert" className={styles.message} data-testid="control-message">
              {message}
            </p>
          ) : permission.canControl ? (
            <p className={styles.author}>{track.author || "ไม่ทราบชื่อศิลปิน"}</p>
          ) : (
            <p role="status" className={styles.lock} data-testid="control-reason">
              <LockIcon />
              <span>{REASON_TH[permission.reason] ?? permission.reason}</span>
            </p>
          )}
        </div>
      </div>
      {permission.canControl ? (
        <div className={styles.controls}>
          <PauseButton className={styles.pause} paused={paused} onClick={togglePause} />
          <SkipButton className={styles.skip} onClick={() => void run({ action: "skip" })} />
        </div>
      ) : null}
      <Progress
        key={track.uri}
        className={styles.progress}
        state={state}
        onSeek={permission.canControl ? (positionMs) => void run({ action: "seek", positionMs }) : undefined}
      />
      {permission.canControl ? <Volume className={styles.volume} state={state} run={run} /> : null}
    </section>
  );
}
