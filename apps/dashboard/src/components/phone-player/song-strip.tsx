"use client";

import type { PlayerState, Track } from "@narze/shared";
import { PauseButton, SkipButton } from "@/components/controls/parts";
import { LikeButton, libraryTrack } from "@/components/like-button";
import { Hair } from "@/components/now-playing/seek";
import { SongPicture } from "@/components/playing-bar/song-picture";
import { SWAP_SMALL, useFade } from "@/lib/use-fade";
import type { usePlayback } from "@/lib/use-playback";
import type { Permission } from "@/lib/use-player";
import styles from "./song-strip.module.css";

/** The song in one line with pause and skip, and how far it is as a line under it. */
export function SongStrip({
  state,
  track,
  permission,
  playback,
  heading,
  by,
}: {
  state: PlayerState;
  track: Track;
  permission: Permission;
  playback: ReturnType<typeof usePlayback>;
  /** It is the page's heading: where the song is nowhere else. */
  heading?: boolean;
  /** With who asked for it. */
  by?: boolean;
}) {
  const { paused, run, togglePause } = playback;
  const artist = track.author || "ไม่ทราบชื่อศิลปิน";
  const words = useFade<HTMLDivElement>(track.uri, SWAP_SMALL);
  return (
    <div className={styles.strip}>
      <SongPicture className={styles.cover} size={48} track={track} />
      <div ref={words} className="tx">
        {heading ? (
          <h1 className={styles.title} data-testid="now-title">
            {track.title}
          </h1>
        ) : (
          <b>{track.title}</b>
        )}
        <small>{by ? `${artist}, ขอโดย ${track.requester.name}` : artist}</small>
      </div>
      {permission.canControl ? (
        <>
          <PauseButton paused={paused} onClick={togglePause} />
          <SkipButton onClick={() => void run({ action: "skip" })} />
        </>
      ) : null}
      <Hair key={track.uri} state={state} />
    </div>
  );
}

/**
 * The song with its picture beside it, where the controls need the room. Why a command failed takes the
 * place of what is under the title, so nothing below moves.
 */
export function SongBeside({ track, by, message }: { track: Track; by?: boolean; message: string | null }) {
  const words = useFade<HTMLDivElement>(track.uri, SWAP_SMALL);
  return (
    <div className={styles.beside}>
      <SongPicture className={styles.picture} size={88} track={track} />
      <div ref={words} className="tx">
        <h1 className={styles.name} data-testid="now-title">
          {track.title}
        </h1>
        {message ? (
          <p role="alert" className={`enter ${styles.said}`} data-testid="control-message">
            {message}
          </p>
        ) : (
          <>
            <small>{track.author || "ไม่ทราบชื่อศิลปิน"}</small>
            {by ? <small>ขอโดย {track.requester.name}</small> : null}
          </>
        )}
      </div>
      <span className="marks">
        <LikeButton track={libraryTrack(track)} />
      </span>
    </div>
  );
}
