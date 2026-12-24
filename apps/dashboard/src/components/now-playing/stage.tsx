"use client";

import { Notification01Icon } from "@hugeicons/core-free-icons";
import type { AvatarOutfit, PlayerState } from "@narze/shared";
import { type CSSProperties, type ReactNode, type RefObject, useEffect, useState } from "react";
import { Controls } from "@/components/controls";
import { LockReason } from "@/components/controls/parts";
import { Artwork, useCover } from "@/components/cover";
import { IconButton } from "@/components/icon";
import { useMood } from "@/lib/mood";
import { useNotifyChoice } from "@/lib/notifications";
import { usePlayback } from "@/lib/use-playback";
import type { Permission, VoiceStatus } from "@/lib/use-player";
import { Idle } from "./idle";
import { Meta } from "./meta";
import styles from "./now-playing.module.css";
import { Seek } from "./seek";
import { VoiceLine, voiceOf } from "./voice-line";

/** What the song has around it, which decides its shape (now-playing.module.css). */
export type StageLayout = "sheet" | "split" | "rooms";

/**
 * The song and its controls, or the Bot at rest while there is none: on the song page and in the two other
 * layouts of a wide screen. Nothing behind it but the song's own colour.
 */
export function Stage({
  guildId,
  state,
  permission,
  voice,
  layout,
  outfit,
  idle,
  box,
}: {
  guildId: string;
  /** Null: no Player at all. */
  state: PlayerState | null;
  permission: Permission;
  voice: VoiceStatus;
  layout: StageLayout;
  /** What the Bot wears while nothing plays. */
  outfit?: AvatarOutfit;
  /** Under the Bot at rest: what to do about it. */
  idle?: ReactNode;
  /** A song's words and controls. Not the resting stage: with no picture beside it, a fade is an empty stage. */
  box?: RefObject<HTMLDivElement | null>;
}) {
  const notify = useNotifyChoice(guildId);
  const playback = usePlayback(guildId, state);
  const { run, dismiss } = playback;
  const track = state?.current ?? null;
  // What went wrong with one song is not said under the next.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `track?.uri` exists only to run this again
  useEffect(() => dismiss(), [track?.uri, dismiss]);
  const [picture, failPicture] = useCover(track?.artworkUrl, track?.uri ?? "");
  const mood = useMood(track, track ? picture?.src : undefined);
  const playing = track !== null;
  const [was, setWas] = useState({ playing, phase: false });
  if (was.playing !== playing) setWas({ playing, phase: true });

  return (
    <section
      className={styles.stage}
      data-layout={layout}
      data-playing={track ? "" : undefined}
      data-phase={was.phase || undefined}
      style={{ "--mood": mood } as CSSProperties}
      aria-labelledby="now-title"
    >
      {state && track ? (
        <>
          <Artwork className={styles.art} picture={picture} fail={failPicture} />
          <div ref={box} className={styles.ctl}>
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
            <VoiceLine voice={voiceOf(state, voice)} />
            <Seek
              key={`progress:${track.uri}`}
              state={state}
              onSeek={permission.canControl ? (positionMs) => run({ action: "seek", positionMs }) : undefined}
            />
            <Controls state={state} permission={permission} playback={playback} big={layout === "sheet"} />
          </div>
        </>
      ) : (
        <div className={styles.ctl}>
          <Idle outfit={outfit} locked={!permission.canControl} />
          {state?.recovering ? (
            <p className="by" data-testid="recovering" role="status">
              กำลังกู้คิวหลังบอทรีสตาร์ท…
            </p>
          ) : null}
          {/* An Idle Player (spec #27): the queue ended and 24/7 keeps the Bot in voice. */}
          {state && !state.recovering && state.twentyFourSeven && state.voiceChannelId ? (
            <p className="by" data-testid="idle-247">
              24/7 · บอทรออยู่ในห้องเสียง
            </p>
          ) : null}
          <VoiceLine voice={voice} />
          {permission.canControl ? null : <LockReason permission={permission} testId="control-reason" />}
          {idle}
        </div>
      )}
    </section>
  );
}
