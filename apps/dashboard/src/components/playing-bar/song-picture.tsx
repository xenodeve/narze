import type { Track } from "@narze/shared";
import { Artwork, useCover } from "@/components/cover";
import styles from "./song-picture.module.css";

/** The picture of what plays now, small: the next song's comes over it (DESIGN.md §7). `className` says how big. */
export function SongPicture({ track, size, className = "" }: { track: Track; size: number; className?: string }) {
  const [picture, fail] = useCover(track.artworkUrl, track.uri);
  return (
    <Artwork picture={picture} fail={fail} size={size} className={`${styles.picture} ${className}`} testId="cover" />
  );
}
