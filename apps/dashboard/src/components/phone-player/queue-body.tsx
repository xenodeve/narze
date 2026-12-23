"use client";

import { PlusSignIcon, VolumeHighIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { PlayerState, Track } from "@narze/shared";
import { useState } from "react";
import { LockReason, LoopButton, ShuffleButton, Volume } from "@/components/controls/parts";
import { QueuePanel } from "@/components/queue-panel";
import { usePlayback } from "@/lib/use-playback";
import type { PlayerView } from "@/lib/use-player";
import { BottomSheet } from "./bottom-sheet";
import styles from "./phone-player.module.css";
import { SongStrip } from "./song-strip";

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
  const playback = usePlayback(guildId, state);
  const { message, run } = playback;
  const [volume, setVolume] = useState(false);
  return (
    <div className={styles.queueBody} inert={!up}>
      <SongStrip state={state} track={track} permission={permission} playback={playback} />
      <div className={styles.list} data-queue-list>
        {permission.canControl ? null : <LockReason className={styles.reason} permission={permission} />}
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
