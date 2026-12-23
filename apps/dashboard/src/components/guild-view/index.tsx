"use client";

import dynamic from "next/dynamic";
import { NowPlaying } from "@/components/now-playing";
import { useSession } from "@/lib/session";
import { usePlayer } from "@/lib/use-player";
import { useWide } from "@/lib/use-wide";

// Only a phone shows it here.
const Home = dynamic(() => import("@/components/home").then((m) => m.Home));

/**
 * One Guild's page: Now Playing for a signed-in member. On a phone a
 * playing song has the app shell's player over the whole page (#188), and Home is what it folds
 * away to show.
 */
export function GuildView({ guildId }: { guildId: string }) {
  const session = useSession();
  const wide = useWide();
  const player = usePlayer(guildId, session.status === "signed-in" ? session.userId : "");

  if (session.status !== "signed-in") return null;
  if (!wide && player.status === "ready" && player.state?.current) return <Home />;
  return <NowPlaying guildId={guildId} userId={session.userId} />;
}
