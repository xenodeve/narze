"use client";

import { PlayIcon, PlusSignIcon, Tick02Icon } from "@hugeicons/core-free-icons";
import { type ReactNode, useRef, useState } from "react";
import { Cover } from "@/components/cover";
import { IconButton } from "@/components/icon";
import type { PlayTarget } from "@/components/select-server";
import { formatTime } from "@/lib/format";
import { useUserId } from "@/lib/session";
import { useFade } from "@/lib/use-fade";
import { useFocusHandover } from "@/lib/use-focus-handover";
import { usePlayer } from "@/lib/use-player";

export interface PickSong {
  title: string;
  uri: string;
  artist: string;
  artwork: string | null | undefined;
  /** Left out where it is not known, as in a chart. */
  durationMs?: number;
}

/** Where a song is in this server right now, and whether this user may add it there. */
export function useSongPlace(guildId: string, song: Pick<PickSong, "title" | "uri" | "artist">) {
  const player = usePlayer(guildId, useUserId());
  const ready = player.status === "ready";
  const state = ready ? player.state : null;
  const current = state?.current ?? null;
  // The same song from another source has another address.
  const same = (t: { uri: string; title: string; author: string }) =>
    t.uri === song.uri || (t.title === song.title && t.author === song.artist);
  return {
    ready,
    current,
    locked: ready && !player.permission.canControl,
    // Not known yet: a song goes in a Queue, which is true either way.
    busy: !ready || current !== null,
    playing: current !== null && same(current),
    /** Its place in the Queue, from 1; 0 when it is not in it. */
    place: (state?.queue.findIndex(same) ?? -1) + 1,
  };
}

/**
 * One song to add. Its second line is the artist, or where the song already is in this server: playing, or
 * its place in the Queue. `before` stands in front of the artist. A `note` takes the artist's place, and
 * the เล่นถัดไป button's room.
 */
export function PickRow({
  song,
  guildId = "",
  before,
  note,
  onPlay,
  heir,
  testId = "song-row",
  children,
}: {
  song: PickSong;
  /** Where it would go; without one nothing is known about it there. */
  guildId?: string;
  before?: ReactNode;
  note?: ReactNode;
  /** A promise keeps the row busy until it is settled. */
  onPlay: (target: PlayTarget) => unknown;
  /** What gets the focus if the row leaves the page with it, as when its song starts. */
  heir?: () => HTMLElement | null;
  testId?: string;
  /** Buttons of the list's own, before the ones that add the song. */
  children?: ReactNode;
}) {
  const row = useRef<HTMLLIElement>(null);
  useFocusHandover(row, heir);
  const [adding, setAdding] = useState(false);
  const { locked, busy, playing, place } = useSongPlace(guildId, song);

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

  const where = adding ? "adding" : playing ? "playing" : place > 0 ? "waiting" : "artist";
  // Not the number: a place that counts down is not news.
  const line = useFade<HTMLElement>(where);

  return (
    <li ref={row} className="row" data-testid={testId}>
      <span className="hit">
        <Cover artwork={song.artwork} uri={song.uri} />
        <span className="tx">
          <b>{song.title}</b>
          <small ref={line} data-in={playing || place > 0 || undefined}>
            {where === "adding"
              ? "กำลังเพิ่ม"
              : where === "playing"
                ? "กำลังเล่นอยู่"
                : where === "waiting"
                  ? `อยู่ในคิว ลำดับที่ ${place}`
                  : (note ?? (
                      <>
                        {before}
                        {song.artist || "ไม่ทราบชื่อศิลปิน"}
                      </>
                    ))}
          </small>
        </span>
      </span>
      {children}
      {locked ? (
        song.durationMs === undefined ? null : (
          <span className="len num">{formatTime(song.durationMs)}</span>
        )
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
            icon={busy ? PlusSignIcon : PlayIcon}
            other={busy ? { icon: Tick02Icon, on: place > 0 } : undefined}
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
