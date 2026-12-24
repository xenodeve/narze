"use client";

import type { PlayTarget } from "@/components/select-server";
import { isSoundCloudLink, isSpotifyCollectionLink, useSources } from "@/lib/catalog";

/** Spec #85: a YouTube/Spotify playlist link plays as one item ("Play Playlist"). */
const isPlaylistLink = (text: string) => /^https?:\/\/\S+(list=|\/playlist\/|\/album\/)/i.test(text);

/** What a pasted link offers in place of search results: it plays as one item, or says why it cannot yet. */
export function LinkPlay({
  link,
  locked,
  onPlay,
}: {
  link: string;
  /** This user may only watch here; the page says why. */
  locked: boolean;
  onPlay: (item: PlayTarget) => void;
}) {
  const sources = useSources();
  const soon =
    isSoundCloudLink(link) && sources?.soundcloud !== true
      ? "SoundCloud รองรับเร็ว ๆ นี้"
      : sources?.spotify === false && isSpotifyCollectionLink(link)
        ? "Spotify รองรับเร็ว ๆ นี้ ตอนนี้วางลิงก์เพลงเดี่ยวของ Spotify ได้"
        : null;
  return soon ? (
    <p role="status" className="empty">
      {soon}
    </p>
  ) : locked ? null : (
    <button type="button" className="btn ink" onClick={() => onPlay({ title: link, query: link })}>
      {isPlaylistLink(link) ? "เล่น Playlist นี้" : "เล่นลิงก์นี้"}
    </button>
  );
}
