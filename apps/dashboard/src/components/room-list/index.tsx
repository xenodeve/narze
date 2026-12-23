"use client";

import type { GuildSummary } from "@narze/shared";
import Link from "next/link";
import { GuildIcon } from "@/components/guild-icon";
import styles from "./room-list.module.css";

/** Three bars that move while something plays. */
export const Bars = ({ on }: { on: boolean }) => (
  <span className="bars" data-on={on} aria-hidden="true">
    <i />
    <i />
    <i />
  </span>
);

/** The song, paused included. A Bot from before the title (#207) only says that it plays. */
const songOf = (g: GuildSummary) => g.title ?? (g.playing ? "กำลังเล่น" : null);

interface RoomListProps {
  guilds: GuildSummary[];
  currentId?: string;
  /** What a press does. Without it a row is a link to the server's page. */
  onPick?: (guildId: string) => void;
}

/** The user's servers, each with the song it plays now: the left menu, the phone's switch and Home. */
export function RoomList({ guilds, currentId, onPick }: RoomListProps) {
  return (
    <ul className={styles.rooms}>
      {guilds.map((g) => {
        const song = songOf(g);
        const row = (
          <>
            <GuildIcon guildId={g.id} name={g.name} iconUrl={g.iconUrl} size={36} />
            <span className="tx">
              <b>{g.name}</b>
              <small data-testid="guild-player">
                {song ?? "ว่าง"}
                {g.badge === "view-only" ? ", ดูได้อย่างเดียว" : ""}
              </small>
            </span>
            {song ? <Bars on={g.playing} /> : null}
          </>
        );
        const props = { className: styles.room, title: g.name, "aria-current": g.id === currentId || undefined };
        return (
          <li key={g.id} data-guild-id={g.id} data-testid={onPick ? undefined : "guild-row"}>
            {onPick ? (
              <button type="button" {...props} onClick={() => onPick(g.id)}>
                {row}
              </button>
            ) : (
              <Link {...props} href={`/guilds/${g.id}`} prefetch={false}>
                {row}
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}
