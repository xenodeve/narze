"use client";

import type { PlayerState, Track } from "@narze/shared";
import type { ReactNode } from "react";
import { SWAP_SMALL, useFade } from "@/lib/use-fade";
import type { Permission } from "@/lib/use-player";
import styles from "./playing-bar.module.css";
import { SongPicture } from "./song-picture";

/** What both bars are given. */
export interface BarProps {
  guildId: string;
  state: PlayerState;
  track: Track;
  permission: Permission;
  /** It comes while the page is looked at, so it rises from the edge. */
  fresh: boolean;
  /** The music ended: it goes, and nothing makes room for it any more. */
  leaving: boolean;
}

/** The picture and the words; a press anywhere on them is a press on `open`, which holds the title. */
export function Song({ track, open, children }: { track: Track; open: ReactNode; children: ReactNode }) {
  const words = useFade<HTMLDivElement>(track.uri, SWAP_SMALL);
  return (
    <div className={`hit ${styles.song}`}>
      <SongPicture className={styles.picture} size={48} track={track} />
      <div ref={words} className="tx">
        <b>{open}</b>
        {children}
      </div>
    </div>
  );
}

export const Said = ({ children }: { children: ReactNode }) => (
  <p role="alert" className={`enter ${styles.said}`} data-testid="control-message">
    {children}
  </p>
);
