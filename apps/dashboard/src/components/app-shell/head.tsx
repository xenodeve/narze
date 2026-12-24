"use client";

import { ArrowDown01Icon } from "@hugeicons/core-free-icons";
import type { GuildSummary } from "@narze/shared";
import type { ReactNode } from "react";
import { GuildIcon } from "@/components/guild-icon";
import { Icon } from "@/components/icon";
import styles from "./head.module.css";

/** The top bar of a phone (#207): the server in use, and `children` at its right end. A wide screen has none. */
export function Head({ inert, children }: { inert: boolean; children: ReactNode }) {
  return (
    <header className={styles.head} inert={inert} data-top-bar>
      {children}
    </header>
  );
}

/** The Current Guild's name in the top bar (#186); a press opens the servers to change it. */
export function GuildSwitch({ guild, onOpen }: { guild: GuildSummary; onOpen: () => void }) {
  return (
    <button type="button" className={styles.switch} aria-haspopup="dialog" onClick={onOpen} data-testid="current-guild">
      <span className="sr-only">เซิร์ฟเวอร์ </span>
      <GuildIcon guildId={guild.id} name={guild.name} iconUrl={guild.iconUrl} size={32} />
      <b>{guild.name}</b>
      <span className="sr-only"> กดเพื่อเปลี่ยน</span>
      <Icon icon={ArrowDown01Icon} size={18} />
    </button>
  );
}
