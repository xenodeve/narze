"use client";

import { ArrowDown01Icon } from "@hugeicons/core-free-icons";
import type { GuildSummary } from "@narze/shared";
import { type ReactNode, useState } from "react";
import { GuildIcon } from "@/components/guild-icon";
import { Icon } from "@/components/icon";
import { RoomList } from "@/components/room-list";
import { Sheet } from "@/components/sheet";
import styles from "./head.module.css";

/** The top bar of a phone (#207): the server in use, and `children` at its right end. A wide screen has none. */
export function Head({ inert, children }: { inert: boolean; children: ReactNode }) {
  return (
    <header className={styles.head} inert={inert} data-top-bar>
      {children}
    </header>
  );
}

/** The Current Guild's name in the top bar (#186); a press changes it without leaving the page. */
export function GuildSwitch({
  guild,
  guilds,
  onPick,
}: {
  guild: GuildSummary;
  guilds: GuildSummary[];
  onPick: (guildId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className={styles.switch}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        data-testid="current-guild"
      >
        <span className="sr-only">เซิร์ฟเวอร์ </span>
        <GuildIcon guildId={guild.id} name={guild.name} iconUrl={guild.iconUrl} size={32} />
        <b>{guild.name}</b>
        <span className="sr-only"> กดเพื่อเปลี่ยน</span>
        <Icon icon={ArrowDown01Icon} size={18} />
      </button>
      <Sheet open={open} title="เปลี่ยนเซิร์ฟเวอร์" onClose={() => setOpen(false)}>
        <RoomList
          guilds={guilds}
          currentId={guild.id}
          onPick={(id) => {
            setOpen(false);
            onPick(id);
          }}
        />
      </Sheet>
    </>
  );
}
