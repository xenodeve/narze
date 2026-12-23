"use client";

import { Stage } from "@/components/now-playing/stage";
import { FaceHead } from "./face-parts";
import type { FaceProps } from "./faces";

/** The default: the song's own stage, over the edge of its Queue (#188, #189). */
export default function SheetFace({ guildId, player, state, before, after }: FaceProps) {
  return (
    <Stage
      layout="phone"
      guildId={guildId}
      state={state}
      permission={player.permission}
      voice={player.voice}
      head={<FaceHead state={state} voice={player.voice} before={before} after={after} />}
    />
  );
}
