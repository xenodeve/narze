"use client";

import { ChartPanel } from "@/components/charts";
import { Often } from "@/components/often";
import type { PlayTarget } from "@/components/select-server";

/** What Search offers before anything is typed (#185): this server's songs first, then the user's own, then the charts. */
export function Suggestions({ guildId, play }: { guildId?: string; play: (target: PlayTarget) => void }) {
  return (
    <div>
      <Often guildId={guildId} limit={6} onPlay={play} />
      <Often mine guildId={guildId} limit={6} onPlay={play} />
      <ChartPanel guildId={guildId} onPlay={play} />
    </div>
  );
}
