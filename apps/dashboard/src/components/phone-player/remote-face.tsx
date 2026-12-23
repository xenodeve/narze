"use client";

import type { PlayerAction } from "@narze/shared";
import { useEffect, useRef, useState } from "react";
import { LockReason, PauseButton, SkipButton, VOLUME_DEBOUNCE_MS } from "@/components/controls/parts";
import { usePassingMessage, usePlayback } from "@/lib/use-playback";
import { FaceHead, Song } from "./face-parts";
import type { FaceProps } from "./faces";
import shared from "./phone-player.module.css";
import styles from "./remote-face.module.css";

const STEP = 10;

/** The remote (#198): pause, skip and the volume as keys to hit without looking. Its Queue is the default's sheet. */
export default function RemoteFace({ guildId, player, state, track, before, after }: FaceProps) {
  const { permission, voice } = player;
  const { paused, message, run, togglePause, dismiss } = usePlayback(guildId, state);
  usePassingMessage(message, dismiss);
  return (
    <div className={styles.remote}>
      <FaceHead state={state} voice={voice} before={before} after={after} />
      <Song state={state} track={track} message={message} run={permission.canControl ? run : undefined} />
      {permission.canControl ? (
        <fieldset className={styles.keys}>
          <legend className="sr-only">ควบคุมการเล่น</legend>
          <PauseButton className={`${styles.key} ${styles.pause}`} paused={paused} onClick={togglePause}>
            {paused ? "เล่นต่อ" : "พัก"}
          </PauseButton>
          <SkipButton className={styles.key} onClick={() => void run({ action: "skip" })}>
            ข้าม
          </SkipButton>
          <VolumeKeys server={Math.min(state.volume, 100)} run={run} />
        </fieldset>
      ) : (
        <LockReason className={shared.reason} permission={permission} testId="control-reason" />
      )}
    </div>
  );
}

/** Louder and quieter by ten. Quick presses add up, and one command goes out once they rest. */
function VolumeKeys({
  server,
  run,
}: {
  server: number;
  run: (command: PlayerAction, revert?: () => void) => Promise<unknown>;
}) {
  const [volume, setVolume] = useState(server);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef(server);
  latest.current = server;
  // Another's change shows at once, but not over presses that are still on their way.
  useEffect(() => {
    if (timer.current === undefined) setVolume(server);
  }, [server]);
  const step = (by: number) => {
    const next = Math.min(100, Math.max(0, volume + by));
    if (next === volume) return;
    setVolume(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = undefined;
      void run({ action: "volume", volume: next }, () => setVolume(latest.current));
    }, VOLUME_DEBOUNCE_MS);
  };
  return (
    <>
      {/* Not `disabled` at the ends, which would drop the focus. */}
      <button
        type="button"
        className={styles.key}
        onClick={() => step(-STEP)}
        aria-disabled={volume === 0 || undefined}
      >
        <span className={styles.sign} aria-hidden="true">
          −
        </span>
        เบาลง
      </button>
      <p role="status" className={styles.volume}>
        <span className={`num ${styles.sign}`}>{volume}</span>
        ความดัง
      </p>
      <button
        type="button"
        className={styles.key}
        onClick={() => step(STEP)}
        aria-disabled={volume === 100 || undefined}
      >
        <span className={styles.sign} aria-hidden="true">
          +
        </span>
        ดังขึ้น
      </button>
    </>
  );
}
