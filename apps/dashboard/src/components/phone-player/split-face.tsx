"use client";

import { GuildSuggestions } from "@/components/catalog/suggestions";
import { Controls } from "@/components/controls";
import { SidePanel } from "@/components/now-playing/side-panel";
import { usePassingMessage, usePlayback } from "@/lib/use-playback";
import { FaceHead, Song } from "./face-parts";
import type { FaceProps } from "./faces";
import styles from "./split-face.module.css";

/** The split screen (#198): the song and its controls above, the Queue and a search below, which alone scroll. */
export default function SplitFace({ guildId, player, state, track, before, after }: FaceProps) {
  const { permission, voice } = player;
  const playback = usePlayback(guildId, state);
  const { message, run, dismiss } = playback;
  usePassingMessage(message, dismiss);
  return (
    <div className={styles.split}>
      <FaceHead state={state} voice={voice} before={before} after={after} />
      <div className={styles.top}>
        {/* The controls under it say what went wrong, with the bar too. */}
        <Song state={state} track={track} message={null} run={permission.canControl ? run : undefined} />
        <Controls guildId={guildId} state={state} permission={permission} playback={playback} canAdd={false} />
      </div>
      <div className={styles.half} data-own-scroll>
        <SidePanel
          guildId={guildId}
          player={player}
          queueOnly={false}
          idle={(play) => <GuildSuggestions guildId={guildId} play={play} />}
        />
      </div>
    </div>
  );
}
