"use client";

import { PlusSignIcon } from "@hugeicons/core-free-icons";
import type { GuildSong, PlayerState } from "@narze/shared";
import { Cover } from "@/components/cover";
import { IconButton } from "@/components/icon";
import { LoadError } from "@/components/load-error";
import { SkeletonRows } from "@/components/skeleton";
import { addSong } from "@/lib/add-song";
import { thaiTime } from "@/lib/format";
import { playOf, useGuildSongs } from "@/lib/use-guild-songs";

export interface Past {
  /** Newest first, without the song that plays now. Null while they load. */
  songs: GuildSong[] | "failed" | null;
  /** There are older ones than these. */
  more: boolean;
  retry: () => void;
}

/** The last songs a server played (#197). As `useGuildSongs`, mount it per Guild. */
export function usePast(guildId: string, state: PlayerState): Past {
  const { songs: page, retry } = useGuildSongs(guildId, playOf(state));
  if (page === null || page === "failed") return { songs: page, more: false, retry };
  const { songs, next } = page;
  // The song playing now is saved as it starts, so it may be the first of them already.
  return { songs: songs[0]?.uri === state.current?.uri ? songs.slice(1) : songs, more: next !== null, retry };
}

/** Adds a song that was played once more. */
export function AddAgain({ guildId, song, line }: { guildId: string; song: GuildSong; line?: boolean }) {
  return (
    <IconButton
      icon={PlusSignIcon}
      line={line}
      label={`เพิ่ม ${song.title} อีกครั้ง`}
      title="เพิ่มต่อคิวอีกครั้ง"
      onClick={() => void addSong({ id: guildId }, { title: song.title, query: song.uri })}
    />
  );
}

/** Those songs as a list: when each played, and for whom. */
export function PastList({
  guildId,
  past: { songs, retry },
  canControl,
}: {
  guildId: string;
  past: Past;
  canControl: boolean;
}) {
  if (songs === null) {
    return (
      <div role="status" aria-busy="true" aria-label="กำลังโหลดประวัติ">
        <SkeletonRows rows={4} />
      </div>
    );
  }
  if (songs === "failed") return <LoadError onRetry={retry}>โหลดประวัติไม่ได้</LoadError>;
  if (songs.length === 0) return <p className="empty">ห้องนี้ยังไม่เคยเล่นเพลง</p>;
  return (
    <ul>
      {songs.map((song) => (
        <li key={song.id} className="row" data-testid="past-song">
          <span className="hit">
            <Cover artwork={song.thumbnail} uri={song.uri} />
            <span className="tx">
              <b>{song.title}</b>
              <small>
                {thaiTime(song.playedAt)}
                {song.requester ? `, ขอโดย ${song.requester.name}` : ""}
              </small>
            </span>
          </span>
          {canControl ? <AddAgain line guildId={guildId} song={song} /> : null}
        </li>
      ))}
    </ul>
  );
}
