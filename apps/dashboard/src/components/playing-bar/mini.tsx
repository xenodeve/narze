"use client";

import { useRef } from "react";
import { PauseButton, SkipButton } from "@/components/controls/parts";
import { Hair } from "@/components/now-playing/seek";
import { useFade } from "@/lib/use-fade";
import { useFocusHandover } from "@/lib/use-focus-handover";
import { usePassingMessage, usePlayback } from "@/lib/use-playback";
import styles from "./playing-bar.module.css";
import { type BarProps, Said, Song } from "./song";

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
  const keys = useFade<HTMLDivElement>(permission.canControl);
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
        <div ref={keys} className={styles.keys}>
          <PauseButton size="sm" paused={paused} onClick={togglePause} />
          <SkipButton onClick={() => void run({ action: "skip" })} />
        </div>
      ) : null}
      <Hair key={track.uri} state={state} />
    </section>
  );
}
