"use client";

import { PlusSignIcon, VolumeHighIcon } from "@hugeicons/core-free-icons";
import type { PlayerState } from "@narze/shared";
import { useState } from "react";
import { LockReason, LoopButton, ShuffleButton, Transport, Volume } from "@/components/controls/parts";
import { Icon, IconButton } from "@/components/icon";
import { Seek } from "@/components/now-playing/seek";
import { QueuePanel } from "@/components/queue-panel";
import { Sheet } from "@/components/sheet";
import { usePlayback } from "@/lib/use-playback";
import type { FaceProps } from "./faces";
import { PastList, usePast } from "./past-list";
import styles from "./phone-player.module.css";
import { SongStrip } from "./song-strip";

/**
 * What is in the phone's Queue sheet (#189): the song in one line, the Queue with what was played before
 * it, which alone scrolls, and under it loop, shuffle, volume and adding a song.
 */
export function QueueBody({ guildId, player, state, track, up, onAdd }: FaceProps & { up: boolean }) {
  const { permission } = player;
  const { canControl } = permission;
  const playback = usePlayback(guildId, state);
  const { message, run } = playback;
  const [volume, setVolume] = useState(false);
  return (
    <div className={`enter ${styles.queueBody}`} inert={!up}>
      <SongStrip by state={state} track={track} permission={permission} playback={playback} />
      <div className={styles.list} data-queue-list>
        {canControl ? null : <LockReason permission={permission} />}
        <QueuePanel guildId={guildId} player={player} times />
        <PastSongs guildId={guildId} state={state} canControl={canControl} />
      </div>
      {message ? (
        <p role="alert" className={`enter ${styles.message} ${styles.inset}`}>
          {message}
        </p>
      ) : null}
      {canControl ? (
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
      <Sheet open={volume && up && canControl} title="ความดัง" onClose={() => setVolume(false)}>
        <Volume state={state} run={run} />
      </Sheet>
    </div>
  );
}

/** What was played before, behind one line under the Queue. Nothing where there is none to show. */
function PastSongs({ guildId, state, canControl }: { guildId: string; state: PlayerState; canControl: boolean }) {
  const past = usePast(guildId, state);
  if (!Array.isArray(past.songs) || past.songs.length === 0) return null;
  return (
    <details className={styles.past}>
      <summary>
        เล่นไปแล้ว {past.songs.length}
        {past.more ? "+" : ""} เพลง
      </summary>
      <PastList guildId={guildId} past={past} canControl={canControl} />
    </details>
  );
}

/** Search first has the Queue behind a button, with every control its one line of the song has no room for (#198). */
export function QueueAndKeys({
  guildId,
  player,
  state,
  playback,
}: Pick<FaceProps, "guildId" | "player" | "state"> & { playback: ReturnType<typeof usePlayback> }) {
  const { canControl } = player.permission;
  const { run } = playback;
  return (
    <>
      <Seek
        key={state.current?.uri}
        state={state}
        onSeek={canControl ? (positionMs) => run({ action: "seek", positionMs }) : undefined}
      />
      {canControl ? (
        <>
          <Transport state={state} playback={playback} />
          <div className={styles.volume}>
            <Volume state={state} run={run} />
          </div>
        </>
      ) : null}
      <QueuePanel guildId={guildId} player={player} />
    </>
  );
}
