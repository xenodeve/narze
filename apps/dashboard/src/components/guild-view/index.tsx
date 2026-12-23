"use client";

import dynamic from "next/dynamic";
import { BotStatusCard } from "@/components/bot-status-card";
import { NowPlaying, PlayerSkeleton } from "@/components/now-playing";
import { useSession } from "@/lib/session";
import { useSongLayout } from "@/lib/song-layout";
import { usePlayer } from "@/lib/use-player";
import { useWide } from "@/lib/use-wide";
import styles from "./guild-view.module.css";

// Only a phone shows it here.
const Home = dynamic(() => import("@/components/home").then((m) => m.Home));
// Each layout is its own chunk, loaded only when it is the chosen one (#199).
const Split = dynamic(() => import("@/components/song-layouts/split").then((m) => m.Split), {
  ssr: false,
  loading: PlayerSkeleton,
});
const Rooms = dynamic(() => import("@/components/song-layouts/rooms").then((m) => m.Rooms), {
  ssr: false,
  loading: PlayerSkeleton,
});

/**
 * One Guild's page: Now Playing for a signed-in member, in the layout chosen in Settings on a wide
 * screen (#199). On a phone a playing song has the app shell's player over the whole page (#188), and
 * Home is what it folds away to show. Home also says when something is wrong with the Bot; a wide screen
 * goes past it to this page (#186), so the page says it too.
 */
export function GuildView({ guildId }: { guildId: string }) {
  const session = useSession();
  const wide = useWide();
  const layout = useSongLayout();
  const player = usePlayer(guildId, session.status === "signed-in" ? session.userId : "");

  if (session.status !== "signed-in") return null;
  if (!wide && player.status === "ready" && player.state?.current) return <Home />;
  const Layout = !wide || layout === "sheet" ? NowPlaying : layout === "split" ? Split : Rooms;
  return (
    <div className={styles.view}>
      {wide ? <BotStatusCard /> : null}
      <Layout guildId={guildId} userId={session.userId} />
    </div>
  );
}

/** All rooms at its own address (#199): it needs no Current Guild. Without a server picked it is only the list. */
export function RoomsView({ userId }: { userId: string }) {
  return (
    <div className={styles.view}>
      <BotStatusCard />
      <Rooms userId={userId} />
    </div>
  );
}
