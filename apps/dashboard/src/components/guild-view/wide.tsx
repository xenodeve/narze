"use client";

import dynamic from "next/dynamic";
import { BotStatusCard } from "@/components/bot-status-card";
import { NowPlaying } from "@/components/now-playing";
import { inPlace } from "@/components/part";
import { useCurrentGuild } from "@/lib/current-guild";
import { useSongLayout } from "@/lib/song-layout";
import styles from "./guild-view.module.css";

// Each layout is its own chunk, loaded only when it is the chosen one (#199).
const Split = inPlace(dynamic(() => import("@/components/song-layouts/split").then((m) => m.Split), { ssr: false }));
const Rooms = inPlace(dynamic(() => import("@/components/song-layouts/rooms").then((m) => m.Rooms), { ssr: false }));

/** Now Playing on a wide screen, in the layout chosen in Settings (#199). */
export function WideGuild({ guildId, userId }: { guildId: string; userId: string }) {
  const layout = useSongLayout();
  if (layout === "sheet") {
    return (
      <div className={styles.view}>
        <BotStatusCard />
        <NowPlaying guildId={guildId} userId={userId} />
      </div>
    );
  }
  const Layout = layout === "split" ? Split : Rooms;
  return (
    <div className={`${styles.view} ${styles.whole}`}>
      <BotStatusCard />
      <Layout guildId={guildId} userId={userId} />
    </div>
  );
}

/** All rooms at its own address (#199), with the Current Guild's song beside them; without one it is only the list. */
export function RoomsView({ userId }: { userId: string }) {
  const current = useCurrentGuild(userId);
  return (
    <div className={`${styles.view} ${styles.whole}`}>
      <BotStatusCard />
      <Rooms userId={userId} guildId={current.status === "ready" ? current.guild?.id : undefined} />
    </div>
  );
}
