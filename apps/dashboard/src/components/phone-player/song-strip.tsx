"use client";

import type { PlayerState, Track } from "@narze/shared";
import { PauseButton, SkipButton } from "@/components/controls/parts";
import { Cover } from "@/components/cover";
import { Progress } from "@/components/now-playing/progress";
import type { usePlayback } from "@/lib/use-playback";
import type { Permission } from "@/lib/use-player";
import styles from "./phone-player.module.css";

/** The song in one line with pause and skip, and how far it is as a line under it. */
export function SongStrip({
  state,
  track,
  permission,
  playback,
  heading: Title = "p",
}: {
  state: PlayerState;
  track: Track;
  permission: Permission;
  playback: ReturnType<typeof usePlayback>;
  heading?: "h1" | "p";
}) {
  const { paused, run, togglePause } = playback;
  return (
    <div className={styles.strip}>
      <span className={styles.cover} aria-hidden="true">
        <Cover className={styles.picture} size={48} artwork={track.artworkUrl} uri={track.uri} />
      </span>
      <div className={styles.words}>
        <Title className={styles.song}>{track.title}</Title>
        <p className={styles.author}>{track.author || "ไม่ทราบชื่อศิลปิน"}</p>
      </div>
      {permission.canControl ? (
        <>
          <PauseButton paused={paused} onClick={togglePause} />
          <SkipButton className={styles.key} onClick={() => void run({ action: "skip" })} />
        </>
      ) : null}
      <Progress key={track.uri} className={styles.hair} state={state} />
    </div>
  );
}
