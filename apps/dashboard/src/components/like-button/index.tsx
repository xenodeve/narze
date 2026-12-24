"use client";

import { FavouriteIcon } from "@hugeicons/core-free-icons";
import type { PlaylistTrack, Track } from "@narze/shared";
import { IconButton } from "@/components/icon";
import { toggleLike, useLikes } from "@/lib/library";

/** A playing or queued track, as the Library stores it. */
export const libraryTrack = (t: Track): PlaylistTrack => ({
  title: t.title,
  artist: t.author,
  duration: t.durationMs,
  thumbnail: t.artworkUrl,
  uri: t.uri,
});

/** A like toggle for one track, on Now Playing, the playing bar, search and the Library (#107). */
export function LikeButton({ track }: { track: PlaylistTrack }) {
  const likes = useLikes();
  const liked = likes?.some((l) => l.uri === track.uri) ?? false;
  return (
    <IconButton
      icon={FavouriteIcon}
      label={`ถูกใจ ${track.title}`}
      title={liked ? "เลิกถูกใจ" : "ถูกใจ"}
      fill={liked}
      aria-pressed={liked}
      disabled={likes === null}
      onClick={() => void toggleLike(track, !liked)}
    />
  );
}
