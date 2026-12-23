"use client";

import type { PlayerAction, PlayerState, Track } from "@narze/shared";
import type { ReactNode } from "react";
import { Cover } from "@/components/cover";
import { LikeButton, libraryTrack } from "@/components/like-button";
import { Progress } from "@/components/now-playing/progress";
import { VoiceLine } from "@/components/now-playing/voice-line";
import type { VoiceStatus } from "@/lib/use-player";
import styles from "./face-parts.module.css";

// What the modes of the phone's player share (#198). The default has the stage's own.

/** The top row: fold, whether it plays, and the buttons that change the mode. A voice drop goes under it. */
export function FaceHead({
  state,
  voice,
  before,
  after,
}: {
  state: PlayerState;
  voice: VoiceStatus;
  before: ReactNode;
  after: ReactNode;
}) {
  return (
    <div className={styles.head} data-face-head>
      {before}
      <p className={styles.status}>{state.paused ? "พักไว้" : "กำลังเล่น"}</p>
      {after}
      {voice ? (
        <div className={styles.voice}>
          <VoiceLine voice={voice} />
        </div>
      ) : null}
    </div>
  );
}

/**
 * The song and how far it is. Why a command failed takes the artist's place, so nothing below moves.
 * `run` makes the bar one to seek with; `tall` puts the picture above the words, across the whole width.
 */
export function Song({
  state,
  track,
  message,
  run,
  tall,
}: {
  state: PlayerState;
  track: Track;
  message: string | null;
  tall?: boolean;
  run?: (command: PlayerAction) => unknown;
}) {
  return (
    <div className={styles.song} data-tall={tall || undefined}>
      <span className={styles.picture} aria-hidden="true">
        <Cover className={styles.cover} size={88} artwork={track.artworkUrl} uri={track.uri} />
      </span>
      <div className={styles.words}>
        <h1 className={styles.title} data-said={message ? "" : undefined} data-testid="now-title">
          {track.title}
        </h1>
        {message ? (
          <p role="alert" className={styles.said} data-testid="control-message">
            {message}
          </p>
        ) : (
          <p className={styles.by}>
            {track.author || "ไม่ทราบชื่อศิลปิน"} · ขอโดย {track.requester.name}
          </p>
        )}
      </div>
      <div className={styles.like}>
        <LikeButton track={libraryTrack(track)} />
      </div>
      <Progress
        key={track.uri}
        className={styles.progress}
        state={state}
        onSeek={run ? (positionMs) => void run({ action: "seek", positionMs }) : undefined}
      />
    </div>
  );
}
