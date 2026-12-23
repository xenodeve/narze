"use client";

import type { Track } from "@narze/shared";
import dynamic from "next/dynamic";
import { lazy, Suspense, useEffect, useState } from "react";
import { loadFace } from "@/components/phone-player/faces";
import { Skeleton } from "@/components/skeleton";
import { useTrackNotifications } from "@/lib/notifications";
import { readPhoneMode } from "@/lib/phone-mode";
import { dropPlayerEntry } from "@/lib/player-history";
import { usePlayer } from "@/lib/use-player";
import { usePresence } from "@/lib/use-presence";
import { useWide } from "@/lib/use-wide";
import styles from "./room.module.css";

// Not on the song page, so that page does not load it (#140).
const PlayingBar = dynamic(() => import("@/components/playing-bar").then((m) => m.PlayingBar), { ssr: false });
// Not next/dynamic: what stands in for it while it loads depends on the page. With the code of the mode this
// browser keeps (#198), at the same time.
const PhonePlayer = lazy(async () => {
  const [player] = await Promise.all([import("@/components/phone-player"), loadFace(readPhoneMode())]);
  return { default: player.PhonePlayer };
});

// In the player's own code, which is here by the time anything asks for it.
const AddSheet = dynamic(() => import("@/components/phone-player").then((m) => m.AddSheet), { ssr: false });

/** Mounted once the Player is known, so the song already playing then is not news. */
function TrackNotifier({ guildId, track }: { guildId: string; track: Track | null }) {
  useTrackNotifications(guildId, track);
  return null;
}

interface RoomProps {
  guildId: string;
  userId: string;
  songPage: boolean;
  /** Told whether the phone's player lies over the page. */
  onCover: (covered: boolean) => void;
}

/**
 * One Guild's Player while the user moves between pages (#187). Always mounted, so its live
 * subscription outlives every page; it notifies of new songs and shows the playing bar, which on a
 * phone unfolds into the whole player (#188).
 */
export function Room({ guildId, userId, songPage, onCover }: RoomProps) {
  const view = usePlayer(guildId, userId);
  const wide = useWide();
  const track = view.status === "ready" ? (view.state?.current ?? null) : null;
  // Nothing to unfold any more: the next song must not open the player over a page by itself, nor over one the
  // user goes back to.
  const idle = view.status === "ready" && !track;
  useEffect(() => {
    if (!idle) return;
    dropPlayerEntry();
    window.addEventListener("popstate", dropPlayerEntry);
    return () => window.removeEventListener("popstate", dropPlayerEntry);
  }, [idle]);
  // Here, not in the player, so the last song can end while the next one is being picked.
  const [adding, setAdding] = useState(false);
  const sheet = usePresence(adding ? true : null).value;

  if (view.status !== "ready") return null;
  const { state, permission } = view;
  return (
    <>
      <TrackNotifier guildId={guildId} track={track} />
      {!state || !track ? null : !wide ? (
        <Suspense
          fallback={
            songPage ? (
              <div className={styles.waiting} role="status" aria-busy="true" aria-label="กำลังโหลดเพลง">
                <Skeleton />
              </div>
            ) : null
          }
        >
          <PhonePlayer
            guildId={guildId}
            player={view}
            state={state}
            track={track}
            songPage={songPage}
            onCover={onCover}
            setAdding={setAdding}
          />
        </Suspense>
      ) : songPage ? null : (
        <PlayingBar guildId={guildId} state={state} track={track} permission={permission} />
      )}
      {sheet ? <AddSheet guildId={guildId} open={adding} onClose={() => setAdding(false)} /> : null}
    </>
  );
}
