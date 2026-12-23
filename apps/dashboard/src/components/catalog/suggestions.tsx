"use client";

import { ChartPanel } from "@/components/charts";
import type { PlayTarget } from "@/components/select-server";
import { TopPlayed } from "@/components/top-played";

/** What Search offers before anything is typed (#185): this server's songs first, then the user's own, then the charts. */
export function Suggestions({ guildId, play }: { guildId?: string; play: (target: PlayTarget) => void }) {
  return (
    <div>
      <TopPlayed title="ห้องนี้เล่นบ่อย" guildId={guildId} onPlay={play} />
      <TopPlayed title="เพลงที่คุณเล่นบ่อย" mine guildId={guildId} onPlay={play} />
      <ChartPanel guildId={guildId} onPlay={play} />
    </div>
  );
}
