"use client";

import { PlusSignIcon, VolumeHighIcon } from "@hugeicons/core-free-icons";
import type { PlayerState, Track } from "@narze/shared";
import { useState } from "react";
import { LockReason, LoopButton, ShuffleButton, Volume } from "@/components/controls/parts";
import { Icon, IconButton } from "@/components/icon";
import { QueuePanel } from "@/components/queue-panel";
import { Sheet } from "@/components/sheet";
import { usePlayback } from "@/lib/use-playback";
import type { PlayerView } from "@/lib/use-player";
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
        <QueuePanel guildId={guildId} player={player} times />
      </div>
      {message ? (
        <p role="alert" className={styles.message}>
          {message}
        </p>
      ) : null}
      {permission.canControl ? (
        <div className={styles.foot}>
          <LoopButton state={state} run={run} />
          <ShuffleButton state={state} run={run} />
          <IconButton icon={VolumeHighIcon} label="ปรับความดัง" onClick={() => setVolume(true)} aria-haspopup="dialog" />
          <button type="button" className="btn ink" onClick={onAdd} aria-haspopup="dialog">
            <Icon icon={PlusSignIcon} />
            เพิ่มเพลง
          </button>
        </div>
      ) : null}
      <Sheet open={volume && up && permission.canControl} title="ความดัง" onClose={() => setVolume(false)}>
        <Volume state={state} run={run} />
      </Sheet>
    </div>
  );
}
