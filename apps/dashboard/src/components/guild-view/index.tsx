"use client";

import dynamic from "next/dynamic";
import { BotStatusCard } from "@/components/bot-status-card";
import { NowPlaying } from "@/components/now-playing";
import { useCurrentGuild } from "@/lib/current-guild";
import { useUserId } from "@/lib/session";
import { useSongLayout } from "@/lib/song-layout";
import { usePlayer } from "@/lib/use-player";
import { useWide } from "@/lib/use-wide";
import styles from "./guild-view.module.css";

// Only a phone shows it here.
const Home = dynamic(() => import("@/components/home").then((m) => m.Home));
// Each layout is its own chunk, loaded only when it is the chosen one (#199).
const Split = dynamic(() => import("@/components/song-layouts/split").then((m) => m.Split), { ssr: false });
const Rooms = dynamic(() => import("@/components/song-layouts/rooms").then((m) => m.Rooms), { ssr: false });

/**
 * One Guild's page: Now Playing for a signed-in member, in the layout chosen in Settings on a wide
 * screen (#199). On a phone a playing song has the app shell's player over the whole page (#188), and
 * Home is what it folds away to show. Home also says when something is wrong with the Bot; a wide screen
 * goes past it to this page (#186), so the page says it too.
 */
export function GuildView({ guildId }: { guildId: string }) {
  const userId = useUserId();
  const wide = useWide();
  const layout = useSongLayout();
  const player = usePlayer(guildId, userId);

  if (!userId) return null;
  if (!wide) {
    if (player.status === "ready" && player.state?.current) return <Home />;
    return <NowPlaying guildId={guildId} userId={userId} />;
  }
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
