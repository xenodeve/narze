"use client";

import { LinkPlay } from "@/components/catalog/link-play";
import { LoadError } from "@/components/load-error";
import { PickRow } from "@/components/pick-row";
import type { PlayTarget } from "@/components/select-server";
import { addSong } from "@/lib/add-song";
import { useSources } from "@/lib/catalog";
import { isLink, useCatalogSearch } from "@/lib/use-catalog-search";
import { useLocked } from "@/lib/use-player";
import styles from "./finder.module.css";
import { Waiting } from "./waiting";

/** The songs a search found, plain. Artists, albums and the choice of source are on the Search page. */
export function Found({ guildId, query }: { guildId: string; query: string }) {
  const sources = useSources();
  const locked = useLocked(guildId);
  const { found, none, failed, searching, retry } = useCatalogSearch(
    query,
    sources?.spotify === false ? "youtubemusic" : "spotify-api",
  );
  const play = (song: PlayTarget) => addSong({ id: guildId }, song);
  if (isLink(query)) {
    return (
      <div className={`enter ${styles.link}`}>
        <LinkPlay link={query} locked={locked} onPlay={play} />
      </div>
    );
  }
  if (found?.tracks.length) {
    return (
      <ul className="enter" aria-label="ผลค้นหา" aria-busy={searching || undefined}>
        {found.tracks.map((t) => (
          <PickRow
            key={`${t.id}-${t.uri}`}
            guildId={guildId}
            song={{ title: t.title, uri: t.uri, artist: t.artist, artwork: t.thumbnail, durationMs: t.duration }}
            onPlay={play}
          />
        ))}
      </ul>
    );
  }
  if (searching) return <Waiting />;
  if (failed) return <LoadError onRetry={retry}>ค้นหาไม่สำเร็จ</LoadError>;
  return found || none ? (
    <p role="status" className="empty enter">
      ไม่เจอ “{(found ?? none)?.query}” ลองคำอื่น หรือวางลิงก์
    </p>
  ) : null;
}
