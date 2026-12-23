"use client";

import type { PlayerState, Track } from "@narze/shared";
import dynamic from "next/dynamic";
import { type CSSProperties, type ReactNode, useEffect, useState } from "react";
import { Controls } from "@/components/controls";
import { PlainCover, useCover } from "@/components/cover";
import { LikeButton, libraryTrack } from "@/components/like-button";
import { MoodAurora } from "@/components/mood-aurora";
import type { Picture } from "@/lib/art";
import { explain, sendCommand } from "@/lib/control";
import { moodFromArtwork, moodFromText } from "@/lib/mood";
import { useNotifyChoice } from "@/lib/notifications";
import type { Permission, VoiceStatus } from "@/lib/use-player";
import { useVoiceSheetOpen } from "@/lib/voice";
import styles from "./now-playing.module.css";
import { Progress } from "./progress";

// The supplied BellToggle (DESIGN.md): "Notify me" for now-playing notifications, per Guild.
const BellToggle = dynamic(() => import("@/components/vendor/bell-toggle/BellToggle"), { ssr: false });

/**
 * The mood for a track: sampled from the picture it shows (`src`) when the host allows, else derived
 * from its title.
 */
function useMood(track: Track | null, src: string | undefined): string {
  const fallback = track ? moodFromText(`${track.title}${track.author}`) : "#8a8a96";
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
function Artwork({ picture, fail }: { picture: Picture | null; fail: (src: string) => void }) {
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
          width={280}
          height={280}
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

const VOICE_TEXT = { reconnecting: "เสียงหลุด กำลังต่อใหม่…", failed: "ต่อเสียงใหม่ไม่สำเร็จ ลองใช้ /join" } as const;

/** A voice drop (spec #28), playing or idle. */
function VoiceLine({ voice }: { voice: VoiceStatus }) {
  if (!voice) return null;
  return (
    <p className={styles.label} data-testid="voice-status" role="status">
      {VOICE_TEXT[voice]}
    </p>
  );
}

/**
 * The song with its controls (#188), on the song page and in the phone's player: artwork, title, seek
 * bar, transport and volume in one screen, the artwork giving way first. `before` and `after` are the
 * two ends of its top row.
 */
export function Stage({
  guildId,
  state,
  permission,
  voice,
  phone = false,
  canAdd = !phone,
  before,
  after,
}: {
  guildId: string;
  /** Null: no Player at all. */
  state: PlayerState | null;
  permission: Permission;
  voice: VoiceStatus;
  /** Fills the phone's player; songs are added from its Queue and from Search. */
  phone?: boolean;
  /** Whether a playing song has the field that adds another under it; without a song it is always there. */
  canAdd?: boolean;
  before: (mood: string) => ReactNode;
  after: ReactNode;
}) {
  const notify = useNotifyChoice(guildId);
  const [seekError, setSeekError] = useState<string | null>(null);
  /** A refused seek says why; the bar itself never moved, since it follows the server's state. */
  const seek = async (positionMs: number) => {
    setSeekError(null);
    setSeekError(explain(await sendCommand(guildId, { action: "seek", positionMs })));
  };
  const track = state?.current ?? null;
  const [picture, failPicture] = useCover(track?.artworkUrl, track?.uri ?? "");
  const mood = useMood(track, track ? picture?.src : undefined);
  const voiceOpen = useVoiceSheetOpen();
  const bell = (
    <BellToggle
      size="md"
      offLabel="แจ้งเตือนฉัน"
      onLabel="จะแจ้งเตือนเมื่อเปลี่ยนเพลง"
      badge={false}
      pressed={notify.optedIn}
      disabled={notify.blocked}
      onChange={(on: boolean) => void notify.toggle(on)}
      color="var(--ink)"
      background="var(--fill)"
      onColor="var(--bg)"
      onBackground="var(--ink)"
    />
  );

  return (
    <section
      className={track ? `${styles.stage} ${styles.playing}` : styles.stage}
      data-phone={phone || undefined}
      style={{ "--mood": mood } as CSSProperties}
      aria-labelledby="now-title"
    >
      {/* The voice sheet's Strands is the one animating canvas while it is open (#113). */}
      <MoodAurora mood={mood} paused={!track || state?.paused === true || voiceOpen} />
      <div className={styles.content}>
        <div className={styles.head}>
          {before(mood)}
          <div className={styles.status}>
            {track ? <p className={styles.label}>{state?.paused ? "พักไว้" : "กำลังเล่น"}</p> : null}
            <VoiceLine voice={voice} />
          </div>
          {after}
        </div>
        {state && track ? (
          <>
            <div className={`${styles.frame} ${styles.phase}`}>
              <Artwork picture={picture} fail={failPicture} />
            </div>
            <div className={`${styles.meta} ${styles.phase}`}>
              <div className={styles.song}>
                <div className={styles.words}>
                  {/* Sibling keys must differ: the title and the progress bar both re-mount per track. */}
                  <h1 id="now-title" key={`title:${track.uri}`} className={styles.title} data-testid="now-title">
                    {track.title}
                  </h1>
                  <p className={styles.author}>{track.author || "ไม่ทราบชื่อศิลปิน"}</p>
                  <p className={styles.requester}>
                    {track.requester.avatarUrl ? (
                      // biome-ignore lint/performance/noImgElement: a 24px Discord avatar
                      <img src={track.requester.avatarUrl} alt="" width={24} height={24} />
                    ) : null}
                    <span>ขอโดย {track.requester.name}</span>
                  </p>
                </div>
                <div className={styles.marks}>
                  {bell}
                  <LikeButton track={libraryTrack(track)} />
                </div>
              </div>
              <Progress
                key={`progress:${track.uri}`}
                state={state}
                onSeek={permission.canControl ? (ms) => void seek(ms) : undefined}
              />
              {seekError ? (
                <p role="alert" className={styles.seekError}>
                  {seekError}
                </p>
              ) : null}
              <Controls guildId={guildId} state={state} permission={permission} canAdd={canAdd} />
            </div>
          </>
        ) : (
          <div className={`${styles.idle} ${styles.phase}`}>
            {state?.recovering ? (
              <p className={styles.label} data-testid="recovering" role="status">
                กำลังกู้คิวหลังบอทรีสตาร์ท…
              </p>
            ) : null}
            {/* An Idle Player (spec #27): the queue ended and 24/7 keeps the Bot in voice. */}
            {state && !state.recovering && state.twentyFourSeven && state.voiceChannelId ? (
              <p className={styles.label} data-testid="idle-247">
                24/7 · บอทรออยู่ในห้องเสียง
              </p>
            ) : null}
            <h1 id="now-title" className={styles.title}>
              ยังไม่มีเพลงเล่นอยู่
            </h1>
            <p className={styles.author}>ใช้ /play ใน Discord หรือเพิ่มเพลงจากตรงนี้ แล้วเพลงจะขึ้นทันที</p>
            <Controls guildId={guildId} state={null} permission={permission} canAdd />
            <div className={styles.bell}>{bell}</div>
          </div>
        )}
      </div>
    </section>
  );
}
