"use client";

import { ChartPanel } from "@/components/charts";
import type { PlayTarget } from "@/components/select-server";
import { TopPlayedPanel } from "@/components/top-played";
import styles from "./browse.module.css";

interface SuggestionsProps {
  guild: { id: string; name: string } | null;
  play: (target: PlayTarget) => void;
}

/** What Search offers before anything is typed (#185). */
export function Suggestions({ guild, play }: SuggestionsProps) {
  return (
    <div className={styles.suggestions}>
      <TopPlayedPanel guild={guild} onPlay={play} />
      <ChartPanel onPlay={play} />
    </div>
  );
}
