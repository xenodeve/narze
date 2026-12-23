"use client";

import { PlayIcon, PlusSignIcon, Tick02Icon } from "@hugeicons/core-free-icons";
import { type ReactNode, useRef, useState } from "react";
import { Cover } from "@/components/cover";
import { IconButton } from "@/components/icon";
import { formatTime } from "@/components/now-playing/seek";
import type { PlayTarget } from "@/components/select-server";
import { useUserId } from "@/lib/session";
import { useFocusHandover } from "@/lib/use-focus-handover";
import { usePlayer } from "@/lib/use-player";

export interface PickSong {
  title: string;
  uri: string;
  artist: string;
  artwork: string | null | undefined;
  /** Absent where the source does not say. */
  durationMs?: number;
}

/**
 * One song to add. Its second line is the artist, or where the song already is in this server: playing, or
 * its place in the Queue. A `note` takes the artist's place, and the เล่นถัดไป button's room.
 */
export function PickRow({
  song,
  guildId = "",
  note,
  onPlay,
  heir,
  testId = "song-row",
}: {
  song: PickSong;
  /** Where it would go; without one nothing is known about it there. */
  guildId?: string;
  note?: ReactNode;
  /** A promise keeps the row busy until it is settled. */
  onPlay: (target: PlayTarget) => unknown;
  /** What gets the focus if the row leaves the page with it, as when its song starts. */
  heir?: () => HTMLElement | null;
  testId?: string;
}) {
  const row = useRef<HTMLLIElement>(null);
  useFocusHandover(row, heir);
  const [adding, setAdding] = useState(false);
  const player = usePlayer(guildId, useUserId());
  const state = player.status === "ready" ? player.state : null;
  const locked = player.status === "ready" && !player.permission.canControl;
  const current = state?.current;
  // Not known yet: a song goes in a Queue, which is true either way.
  const busy = player.status !== "ready" || Boolean(current);
  // The same song from another source has another address.
  const same = (t: { uri: string; title: string; author: string }) =>
    t.uri === song.uri || (t.title === song.title && t.author === song.artist);
  const playing = current ? same(current) : false;
  const place = (state?.queue.findIndex(same) ?? -1) + 1;

  const play = async (how?: "next") => {
    // A second press while the first is on its way is not a second song.
    if (adding) return;
    setAdding(true);
    try {
      await onPlay({ title: song.title, query: song.uri, how });
    } finally {
      setAdding(false);
    }
  };

  return (
    <li ref={row} className="row" data-testid={testId}>
      <span className="hit">
        <Cover artwork={song.artwork} uri={song.uri} />
        <span className="tx">
          <b>{song.title}</b>
          <small data-in={playing || place > 0 || undefined}>
            {adding
              ? "กำลังเพิ่ม"
              : playing
                ? "กำลังเล่นอยู่"
                : place > 0
                  ? `อยู่ในคิว ลำดับที่ ${place}`
                  : (note ?? (song.artist || "ไม่ทราบชื่อศิลปิน"))}
          </small>
        </span>
      </span>
      {locked ? (
        <span className="len num">{song.durationMs === undefined ? null : formatTime(song.durationMs)}</span>
      ) : (
        <>
          {busy && !note ? (
            <button
              type="button"
              className="text"
              aria-label={`เล่นถัดไป: ${song.title}`}
              aria-disabled={adding || undefined}
              onClick={() => void play("next")}
            >
              เล่นถัดไป
            </button>
          ) : null}
          <IconButton
            icon={!busy ? PlayIcon : place > 0 ? Tick02Icon : PlusSignIcon}
            line
            label={busy ? `เพิ่ม ${song.title} ต่อคิว` : `เล่น ${song.title}`}
            title={busy ? "เพิ่มต่อคิว" : "เล่น"}
            // Not `disabled`, which would drop the focus.
            aria-disabled={adding || undefined}
            onClick={() => void play()}
          />
        </>
      )}
    </li>
  );
}
