"use client";

import { PlusSignIcon, VolumeHighIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { PlayerState, Track } from "@narze/shared";
import { useState } from "react";
import { LockIcon, LoopButton, PauseButton, ShuffleButton, SkipButton, Volume } from "@/components/controls/parts";
import { Progress } from "@/components/now-playing/progress";
import { QueuePanel } from "@/components/queue-panel";
import { REASON_TH } from "@/lib/control";
import { usePlayback } from "@/lib/use-playback";
import type { PlayerView } from "@/lib/use-player";
import { BottomSheet } from "./bottom-sheet";
import styles from "./phone-player.module.css";

/**
 * What is in the phone's Queue sheet (#189): the song in one line, the Queue, which alone scrolls, and
 * under it loop, shuffle, volume and adding a song.
 */
export function QueueBody({
  guildId,
  player,
  state,
  track,
  up,
  onAdd,
}: {
  guildId: string;
  player: Extract<PlayerView, { status: "ready" }>;
  state: PlayerState;
  track: Track;
  up: boolean;
  onAdd: () => void;
}) {
  const { permission } = player;
  const { paused, message, run, togglePause } = usePlayback(guildId, state);
  const [volume, setVolume] = useState(false);
  return (
    <div className={styles.queueBody} inert={!up}>
      <div className={styles.strip}>
        <span className={styles.cover} aria-hidden="true">
          {track.artworkUrl ? (
            // biome-ignore lint/performance/noImgElement: 48px cover from YouTube/Spotify CDNs
            <img src={track.artworkUrl} alt="" width={48} height={48} />
          ) : (
            (Array.from(track.title)[0] ?? "♪")
          )}
        </span>
        <div className={styles.words}>
          <p className={styles.song}>{track.title}</p>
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
      <div className={styles.list} data-queue-list>
        {permission.canControl ? null : (
          <p role="status" className={styles.lock}>
            <LockIcon />
            {REASON_TH[permission.reason] ?? permission.reason}
          </p>
        )}
        <QueuePanel
          guildId={guildId}
          queue={state.queue}
          revision={state.revision}
          permission={permission}
          jumping={player.jumping}
        />
      </div>
      {message ? (
        <p role="alert" className={styles.message}>
          {message}
        </p>
      ) : null}
      {permission.canControl ? (
        <div className={styles.foot}>
          <LoopButton className={styles.key} state={state} run={run} />
          <ShuffleButton className={styles.key} state={state} run={run} />
          <button
            type="button"
            className={styles.key}
            onClick={() => setVolume(true)}
            aria-haspopup="dialog"
            aria-label="ปรับความดัง"
            title="ปรับความดัง"
          >
            <HugeiconsIcon icon={VolumeHighIcon} size={20} strokeWidth={1.75} aria-hidden="true" />
          </button>
          <button type="button" className={styles.add} onClick={onAdd} aria-haspopup="dialog">
            <HugeiconsIcon icon={PlusSignIcon} size={20} strokeWidth={1.75} aria-hidden="true" />
            เพิ่มเพลง
          </button>
        </div>
      ) : null}
      <BottomSheet open={volume && up && permission.canControl} title="ความดัง" onClose={() => setVolume(false)}>
        <Volume className={styles.slider} state={state} run={run} />
      </BottomSheet>
    </div>
  );
}
