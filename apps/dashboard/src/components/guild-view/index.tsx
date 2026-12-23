"use client";

import dynamic from "next/dynamic";
import { SignInPrompt } from "@/components/account";
import { NowPlaying } from "@/components/now-playing";
import { useSession } from "@/lib/session";
import { usePlayer } from "@/lib/use-player";
import { useWide } from "@/lib/use-wide";

// Only a phone shows it here.
const Home = dynamic(() => import("@/components/home").then((m) => m.Home));

/**
 * One Guild's page: Now Playing for a signed-in member; a sign-in prompt otherwise. On a phone a
 * playing song has the app shell's player over the whole page (#188), and Home is what it folds
 * away to show.
 */
export function GuildView({ guildId }: { guildId: string }) {
  const session = useSession();
  const wide = useWide();
  const player = usePlayer(guildId, session.status === "signed-in" ? session.userId : "");

  if (session.status === "loading") return null;
  if (session.status === "signed-out") {
    return <SignInPrompt>เข้าสู่ระบบด้วย Discord ก่อน แล้วจะเห็นเพลงที่เล่นอยู่ในเซิร์ฟเวอร์นี้</SignInPrompt>;
  }
  if (!wide && player.status === "ready" && player.state?.current) return <Home />;
  return <NowPlaying guildId={guildId} userId={session.userId} />;
}
