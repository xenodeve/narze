"use client";

import { useEffect } from "react";
import { NowPlaying } from "@/components/now-playing";
import { SELECTED_GUILD_KEY } from "@/lib/last-guild";
import { useSession } from "@/lib/session";

/** One Guild's page: Now Playing for a signed-in member. */
export function GuildView({ guildId }: { guildId: string }) {
  const session = useSession();

  useEffect(() => {
    try {
      window.localStorage.setItem(SELECTED_GUILD_KEY, guildId);
    } catch {
      // Storage may be unavailable (private mode); the selection is a convenience only.
    }
  }, [guildId]);

  if (session.status !== "signed-in") return null;
  return <NowPlaying guildId={guildId} userId={session.userId} />;
}
