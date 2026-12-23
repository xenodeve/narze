"use client";

import { Notification01Icon } from "@hugeicons/core-free-icons";
import type { AvatarOutfit, PlayerState, Track } from "@narze/shared";
import { type CSSProperties, type ReactNode, useEffect, useState } from "react";
import { Controls } from "@/components/controls";
import { LockReason } from "@/components/controls/parts";
import { PlainCover, useCover } from "@/components/cover";
import { IconButton } from "@/components/icon";
import type { Picture } from "@/lib/art";
import { moodFromArtwork, moodFromText } from "@/lib/mood";
import { useNotifyChoice } from "@/lib/notifications";
import { usePlayback } from "@/lib/use-playback";
import type { Permission, VoiceStatus } from "@/lib/use-player";
import { Idle } from "./idle";
import { Meta } from "./meta";
import styles from "./now-playing.module.css";
import { Seek } from "./seek";
import { VoiceLine } from "./voice-line";

/**
 * The mood for a track: sampled from the picture it shows (`src`) when the host allows, else derived
 * from its title.
 */
export function useMood(track: Track | null, src: string | undefined): string {
  const fallback = track ? moodFromText(`${track.title}${track.author}`) : "transparent";
  const [mood, setMood] = useState(fallback);
  useEffect(() => {
    setMood(fallback);
    if (!src) return;
    let live = true;
    void moodFromArtwork(src).then((sampled) => {
      if (live && sampled) setMood(sampled);
    });
    return () => {
      live = false;
    };
  }, [src, fallback]);
  return mood;
}

/**
 * The song's picture with a 420 ms crossfade: the previous one stays underneath until the new one has
 * loaded. One that cannot load gives way to the next choice (#192).
 */
export function Artwork({ picture, fail }: { picture: Picture | null; fail: (src: string) => void }) {
  const [layers, setLayers] = useState<Picture[]>(picture ? [picture] : []);
  const src = picture?.src;
  const y = picture?.y ?? 50;
  useEffect(() => {
    if (!src) return setLayers([]);
    setLayers((current) => (current.at(-1)?.src === src ? current : [...current.slice(-1), { src, y }]));
  }, [src, y]);

  return (
    <div className={styles.art}>
      {layers.length === 0 ? <PlainCover className={styles.artEmpty} /> : null}
      {layers.map((layer, i) => (
        // biome-ignore lint/performance/noImgElement: cover art from YouTube/Spotify CDNs, crossfaded by hand
        <img
          key={layer.src}
          src={layer.src}
          alt=""
          width={460}
          height={460}
          className={styles.cover}
          style={{ objectPosition: `50% ${layer.y}%` }}
          data-top={i === layers.length - 1}
          data-testid="now-artwork"
          onLoad={(e) => e.currentTarget.setAttribute("data-loaded", "true")}
          onError={() => {
            setLayers((current) => current.filter((l) => l.src !== layer.src));
            fail(layer.src);
          }}
        />
      ))}
    </div>
  );
}

/** What the song has around it, which decides its shape (now-playing.module.css). */
export type StageLayout = "sheet" | "split" | "rooms" | "phone";

/**
 * The song and its controls, or the Bot at rest while there is none: on the song page, in the two other
 * layouts and in the phone's player. Nothing behind it but the song's own colour.
 */
export function Stage({
  guildId,
  state,
  permission,
  voice,
  layout,
  outfit,
  head,
  idle,
}: {
  guildId: string;
  /** Null: no Player at all. */
  state: PlayerState | null;
  permission: Permission;
  voice: VoiceStatus;
  layout: StageLayout;
  /** What the Bot wears while nothing plays. */
  outfit?: AvatarOutfit;
  /** Over the song, in the phone's player: it says how the voice connection is. */
  head?: ReactNode;
  /** Under the Bot at rest: what to do about it. */
  idle?: ReactNode;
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

  return (
    <section
      className={styles.stage}
      data-layout={layout}
      data-playing={track ? "" : undefined}
      style={{ "--mood": mood } as CSSProperties}
      aria-labelledby="now-title"
    >
      {head}
      {state && track ? (
        <>
          <Artwork picture={picture} fail={failPicture} />
          <div className={styles.ctl}>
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
            {head ? null : <VoiceLine voice={voice} />}
            <Seek
              key={`progress:${track.uri}`}
              state={state}
              onSeek={permission.canControl ? (positionMs) => void run({ action: "seek", positionMs }) : undefined}
            />
            <Controls
              state={state}
              permission={permission}
              playback={playback}
              big={layout === "sheet" || layout === "phone"}
            />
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
