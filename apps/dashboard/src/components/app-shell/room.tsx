"use client";

import type { Track } from "@narze/shared";
import dynamic from "next/dynamic";
import { useTrackNotifications } from "@/lib/notifications";
import { usePlayer } from "@/lib/use-player";

// Not on the song page, so that page does not load it (#140).
const PlayingBar = dynamic(() => import("@/components/playing-bar").then((m) => m.PlayingBar), { ssr: false });

/** Mounted once the Player is known, so the song already playing then is not news. */
function TrackNotifier({ guildId, track }: { guildId: string; track: Track | null }) {
  useTrackNotifications(guildId, track);
  return null;
}

/**
 * One Guild's Player while the user moves between pages (#187). Always mounted, so its live
 * subscription outlives every page; it notifies of new songs and shows the playing bar.
 */
export function Room({ guildId, userId, songPage }: { guildId: string; userId: string; songPage: boolean }) {
  const view = usePlayer(guildId, userId);
  if (view.status !== "ready") return null;
  const { state, permission } = view;
  return (
    <>
      <TrackNotifier guildId={guildId} track={state?.current ?? null} />
      {state?.current && !songPage ? (
        <PlayingBar guildId={guildId} state={state} track={state.current} permission={permission} />
      ) : null}
    </>
  );
}
