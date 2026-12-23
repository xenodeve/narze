"use client";

import { ChartPanel } from "@/components/charts";
import type { PlayTarget } from "@/components/select-server";
import { TopPlayedPanel } from "@/components/top-played";
import { useSession } from "@/lib/session";
import { useGuilds } from "@/lib/use-guilds";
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

/** The same for one server, known by its id: in the phone's player (#198). */
export function GuildSuggestions({ guildId, play }: { guildId: string; play: SuggestionsProps["play"] }) {
  const session = useSession();
  const view = useGuilds(session.status === "signed-in" ? session.userId : "");
  const guild = view.status === "ready" ? view.guilds.find((g) => g.id === guildId) : null;
  return <Suggestions guild={guild ?? null} play={play} />;
}
