"use client";

import { ArrowDown01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { GuildSummary } from "@narze/shared";
import dynamic from "next/dynamic";
import { useCallback, useState } from "react";
import { GuildIcon } from "@/components/guild-icon";
import styles from "./guild-switch.module.css";

// Loaded on the first press: the top bar is on every page, and the picker brings zod with it (#140).
const SelectServer = dynamic(() => import("@/components/select-server").then((m) => m.SelectServer), { ssr: false });

/** The Current Guild's name, on every page (#186); a press changes it without leaving the page. */
export function GuildSwitch({ guild, onPick }: { guild: GuildSummary; onPick: (guildId: string) => void }) {
  const [open, setOpen] = useState(false);
  const [opened, setOpened] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <button
        type="button"
        className={styles.guild}
        aria-haspopup="dialog"
        onClick={() => {
          setOpen(true);
          setOpened(true);
        }}
        data-testid="current-guild"
      >
        <span className="sr-only">เซิร์ฟเวอร์ </span>
        <GuildIcon
          guildId={guild.id}
          name={guild.name}
          iconUrl={guild.iconUrl}
          size={24}
          testId="current-guild-icon"
          monogramTestId="current-guild-monogram"
        />
        <span className={styles.name}>{guild.name}</span>
        <span className="sr-only"> กดเพื่อเปลี่ยน</span>
        <HugeiconsIcon icon={ArrowDown01Icon} size={16} strokeWidth={1.75} aria-hidden="true" className={styles.more} />
      </button>
      {opened ? (
        <SelectServer
          open={open}
          currentId={guild.id}
          onPick={(picked) => {
            setOpen(false);
            onPick(picked.id);
          }}
          onClose={close}
        />
      ) : null}
    </>
  );
}
