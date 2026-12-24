"use client";

import Link from "next/link";
import { useLayoutEffect, useRef } from "react";
import { LockReason, Transport, Volume } from "@/components/controls/parts";
import { LikeButton, libraryTrack } from "@/components/like-button";
import { Seek } from "@/components/now-playing/seek";
import { useFade } from "@/lib/use-fade";
import { useFocusHandover } from "@/lib/use-focus-handover";
import { usePassingMessage, usePlayback } from "@/lib/use-playback";
import styles from "./playing-bar.module.css";
import { type BarProps, Said, Song } from "./song";

/**
 * The song playing in the Current Guild with all its controls, along the bottom of every page of a wide
 * screen but its own (#187, DESIGN.md §4). Without Control Permission the reason is there instead of the
 * buttons.
 */
export function NowBar({ guildId, state, track, permission, fresh, leaving }: BarProps) {
  const playback = usePlayback(guildId, state);
  const { message, run, dismiss } = playback;
  usePassingMessage(message, dismiss);
  const root = useRef<HTMLElement>(null);
  useFocusHandover(root);
  // It is as high as what is in it, and less without the buttons.
  useLayoutEffect(() => {
    const bar = root.current;
    if (!bar) return;
    const { style } = document.documentElement;
    const observer = new ResizeObserver(() => style.setProperty("--bar-h", `${bar.getBoundingClientRect().height}px`));
    observer.observe(bar, { box: "border-box" });
    return () => {
      observer.disconnect();
      style.removeProperty("--bar-h");
    };
  }, []);
  const { canControl } = permission;
  const keys = useFade<HTMLDivElement>(canControl);
  const volume = useFade<HTMLDivElement>(canControl);
  return (
    <section
      ref={root}
      className={styles.now}
      aria-label="เพลงที่กำลังเล่น"
      inert={leaving}
      data-playing-bar={!leaving || undefined}
      data-enter={(fresh && !leaving) || undefined}
      data-leaving={leaving || undefined}
      data-testid="playing-bar"
    >
      <div className={styles.strip}>
        <Song
          track={track}
          open={
            // Not prefetched: it is on every page, and the song page is the heaviest (#140).
            <Link className={styles.open} href={`/guilds/${guildId}`} prefetch={false}>
              <span className="sr-only">เปิดหน้าเพลง </span>
              {track.title}
            </Link>
          }
        >
          {message ? <Said>{message}</Said> : <small>{track.author || "ไม่ทราบชื่อศิลปิน"}</small>}
        </Song>
        <LikeButton track={libraryTrack(track)} />
      </div>
      <div ref={keys} className={styles.mid}>
        {canControl ? (
          <Transport state={state} playback={playback} size="md" />
        ) : (
          <LockReason className={styles.lock} permission={permission} testId="control-reason" />
        )}
        <Seek
          key={track.uri}
          state={state}
          onSeek={canControl ? (positionMs) => run({ action: "seek", positionMs }) : undefined}
        />
      </div>
      <div ref={volume}>{canControl ? <Volume state={state} run={run} /> : null}</div>
    </section>
  );
}
