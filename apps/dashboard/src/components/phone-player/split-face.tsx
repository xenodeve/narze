"use client";

import { GuildSuggestions } from "@/components/catalog/suggestions";
import { Controls } from "@/components/controls";
import { SidePanel } from "@/components/now-playing/side-panel";
import { usePlayback } from "@/lib/use-playback";
import { FaceHead, Song } from "./face-parts";
import type { FaceProps } from "./faces";
import styles from "./split-face.module.css";

/** The split screen (#198): the song and its controls above, the Queue and a search below, which alone scroll. */
export default function SplitFace({ guildId, player, state, track, before, after }: FaceProps) {
  const { permission, voice } = player;
  // The bar's own; the controls under it have theirs, and say what went wrong there.
  const { message, run } = usePlayback(guildId, state);
  return (
    <div className={styles.split}>
      <FaceHead state={state} voice={voice} before={before} after={after} />
      <div className={styles.top}>
        <Song state={state} track={track} message={message} run={permission.canControl ? run : undefined} />
        <Controls guildId={guildId} state={state} permission={permission} canAdd={false} />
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
