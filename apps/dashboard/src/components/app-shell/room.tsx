"use client";

import type { Track } from "@narze/shared";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { lazy, type ReactNode, Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import { floating } from "@/components/part";
import { loadFace } from "@/components/phone-player/faces";
import { useTrackNotifications } from "@/lib/notifications";
import { readPhoneMode } from "@/lib/phone-mode";
import { dropPlayerEntry } from "@/lib/player-history";
import { type PlayerView, usePlayer } from "@/lib/use-player";
import { usePresence } from "@/lib/use-presence";
import { useWide } from "@/lib/use-wide";
import styles from "./room.module.css";

// Not on the song page, so that page does not load it (#140).
const NowBar = floating(dynamic(() => import("@/components/playing-bar").then((m) => m.NowBar), { ssr: false }));
// Not next/dynamic: what stands in for it while it loads depends on the page. With the code of the mode this
// browser keeps (#198), at the same time.
const PhonePlayer = floating(
  lazy(async () => {
    const [player] = await Promise.all([import("@/components/phone-player"), loadFace(readPhoneMode())]);
    return { default: player.PhonePlayer };
  }),
);

// Loaded when it is first asked for: most looks at the song add nothing (#140, #209).
const AddSheet = floating(
  dynamic(() => import("@/components/phone-player/add-sheet").then((m) => m.AddSheet), { ssr: false }),
);

/** Mounted once the Player is known, so the song already playing then is not news. */
function TrackNotifier({ guildId, track }: { guildId: string; track: Track | null }) {
  useTrackNotifications(guildId, track);
  return null;
}

/** The bar's and the phone player's way out (playing-bar.module.css, phone-player/slide.ts). */
const LEAVE_MS = 320;
/** The whole of a Sheet's way down (components/sheet). */
export const SHEET_MS = 360;

interface RoomProps {
  guildId: string;
  userId: string;
  /** The list of servers has a song for it, which is there before the Player is. */
  playing: boolean;
  /** Its page is on the way, and the last server's is still there. */
  arriving: boolean;
  songPage: boolean;
  /** Its name, for the top row of the phone's player. */
  server: ReactNode;
  /** Told whether the phone's player lies over the page. */
  onCover: (covered: boolean) => void;
}

type Ready = Extract<PlayerView, { status: "ready" }>;

interface Seen {
  guildId: string;
  song: boolean;
  started: boolean;
  songPage: boolean;
  left: boolean;
  wide: boolean;
  /** The last one with a song. */
  last: Ready | undefined;
}

/**
 * One Guild's Player while the user moves between pages (#187). Always mounted, so its live
 * subscription outlives every page; it notifies of new songs and shows the playing bar, which on a
 * phone unfolds into the whole player (#188). Another server takes the same place, so that player stays
 * open over the change.
 */
export function Room({ guildId, userId, playing, arriving, songPage, server, onCover }: RoomProps) {
  const view = usePlayer(guildId, userId);
  const wide = useWide();
  const ready = view.status === "ready" ? view : null;
  const track = ready?.state?.current ?? null;
  // How this server was a moment ago says what is news. Each stays true for as long as it is on screen: the code
  // of what shows it may come later.
  const seen = useRef<Seen>(undefined);
  const before = seen.current?.guildId === guildId ? seen.current : undefined;
  /** A turned phone shows the same song in another place: no news. */
  const turned = before !== undefined && before.wide !== wide;
  /** The music began here, and was not found playing. */
  const started = track !== null && before !== undefined && !turned && (!before.song || before.started);
  /** The song page had the song until now. */
  const left = !songPage && before !== undefined && !turned && (before.songPage || before.left);
  useEffect(() => {
    if (!ready) return;
    const last = track ? ready : before?.last;
    seen.current = { guildId, song: track !== null, started, songPage, left, wide, last };
  });
  // When the music ends, the last song is what goes.
  const kept = usePresence(track ? guildId : null, LEAVE_MS).value === guildId;
  const last = ready && !track && kept ? before?.last : undefined;
  const leaving = last !== undefined;
  const player = track ? ready : (last ?? null);
  useLayoutEffect(() => {
    if (!leaving || !document.activeElement?.closest("[data-leaving]")) return;
    // Once the page can be reached again.
    setTimeout(() => document.querySelector<HTMLElement>("main")?.focus({ preventScroll: true }));
  }, [leaving]);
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
  const sheet = usePresence(adding ? true : null, SHEET_MS).value;
  // It belongs to the page it was opened over: Back takes both away.
  const pathname = usePathname();
  const [page, setPage] = useState(pathname);
  if (page !== pathname) {
    setPage(pathname);
    setAdding(false);
  }

  const held = !track && (view.status === "loading" ? playing || arriving : ready !== null && arriving);
  const song = player?.state?.current;
  return (
    <>
      {ready ? <TrackNotifier key={guildId} guildId={guildId} track={track} /> : null}
      {!wide && (player || held) ? (
        <Suspense
          fallback={
            songPage && !started ? (
              <div className={styles.waiting} role="status" aria-busy="true" aria-label="กำลังโหลดเพลง" />
            ) : null
          }
        >
          <PhonePlayer
            guildId={guildId}
            player={player}
            songPage={songPage}
            server={server}
            started={started}
            leaving={leaving}
            onCover={onCover}
            setAdding={setAdding}
          />
        </Suspense>
      ) : null}
      {wide && !songPage && player?.state && song ? (
        <NowBar
          key={guildId}
          guildId={guildId}
          state={player.state}
          track={song}
          permission={player.permission}
          fresh={started || left}
          leaving={leaving}
        />
      ) : null}
      {sheet ? <AddSheet guildId={guildId} open={adding} onClose={() => setAdding(false)} /> : null}
    </>
  );
}
