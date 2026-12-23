"use client";

import { useState } from "react";
import { type Picture, standIn } from "@/lib/art";
import styles from "./cover.module.css";

/**
 * What a song shows (#192): its artwork, else its stand-in picture, else null for the plain pattern.
 * `fail` drops a picture that did not load, for the next choice. A stand-in is only ever drawn; it
 * is never saved as the song's artwork.
 */
export function useCover(
  artwork: string | null | undefined,
  uri: string,
): [picture: Picture | null, fail: (src: string) => void] {
  // The addresses that failed, not a flag: another song, or new artwork, gets a fresh try.
  const [failed, setFailed] = useState<string[]>([]);
  const choices = [artwork ? { src: artwork, y: 50 } : null, standIn(uri)];
  return [
    choices.find((p) => p && !failed.includes(p.src)) ?? null,
    (src) => setFailed((all) => (all.includes(src) ? all : [...all, src])),
  ];
}

/** The plain pattern: ink stripes, for a song with no picture at all. */
export function PlainCover({ className = "" }: { className?: string }) {
  return <span className={`${styles.plain} ${className}`} data-testid="cover-plain" aria-hidden="true" />;
}

/** A song's 40px picture in a list row. */
export function Cover({ artwork, uri }: { artwork: string | null | undefined; uri: string }) {
  const [picture, fail] = useCover(artwork, uri);
  if (!picture) return <PlainCover className={styles.cover} />;
  return (
    // biome-ignore lint/performance/noImgElement: 40px cover from YouTube, Spotify or Apple CDNs
    <img
      key={picture.src}
      className={styles.cover}
      style={{ objectPosition: `50% ${picture.y}%` }}
      src={picture.src}
      alt=""
      width={40}
      height={40}
      loading="lazy"
      onError={() => fail(picture.src)}
      data-testid="cover"
    />
  );
}
