"use client";

import { Notification01Icon } from "@hugeicons/core-free-icons";
import { type CSSProperties, useEffect } from "react";
import { LockReason, Transport, Volume } from "@/components/controls/parts";
import { useCover } from "@/components/cover";
import { IconButton } from "@/components/icon";
import { Meta } from "@/components/now-playing/meta";
import { Seek } from "@/components/now-playing/seek";
import { Artwork, useMood } from "@/components/now-playing/stage";
import { useNotifyChoice } from "@/lib/notifications";
import { usePlayback } from "@/lib/use-playback";
import type { FaceProps } from "./faces";
import shared from "./phone-player.module.css";
import styles from "./sheet-face.module.css";

/** The default (#188): the song's picture as big as the screen lets it be, over the edge of its Queue. */
export default function SheetFace({ guildId, player: { permission }, state, track }: FaceProps) {
  const { canControl } = permission;
  const playback = usePlayback(guildId, state);
  const { message, run, dismiss } = playback;
  // What went wrong with one song is not said under the next.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `track.uri` exists only to run this again
  useEffect(() => dismiss(), [track.uri, dismiss]);
  const [picture, failPicture] = useCover(track.artworkUrl, track.uri);
  const mood = useMood(track, picture?.src);
  const notify = useNotifyChoice(guildId);
  return (
    <section
      className={`${styles.stage} ${shared.glow}`}
      style={{ "--mood": mood } as CSSProperties}
      aria-labelledby="now-title"
    >
      <div className={styles.art}>
        <Artwork picture={picture} fail={failPicture} />
      </div>
      <div className={styles.ctl} data-testid="controls" data-can-control={canControl}>
        <Meta track={track}>
          <IconButton
            icon={Notification01Icon}
            label="แจ้งเตือนฉัน"
            title={notify.optedIn ? "จะแจ้งเตือนเมื่อเปลี่ยนเพลง" : "แจ้งเตือนฉันเมื่อเปลี่ยนเพลง"}
            fill={notify.optedIn}
            aria-pressed={notify.optedIn}
            disabled={notify.blocked}
            onClick={() => void notify.toggle(!notify.optedIn)}
          />
        </Meta>
        <Seek
          key={track.uri}
          state={state}
          onSeek={canControl ? (positionMs) => void run({ action: "seek", positionMs }) : undefined}
        />
        {canControl ? (
          <>
            <Transport state={state} playback={playback} size="xl" />
            <Volume state={state} run={run} />
          </>
        ) : (
          <LockReason permission={permission} testId="control-reason" />
        )}
        {message ? (
          <p role="alert" className={shared.message} data-testid="control-message">
            {message}
          </p>
        ) : null}
      </div>
    </section>
  );
}
