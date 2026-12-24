"use client";

import { useEffect, useId } from "react";
import { AddedToast } from "@/components/app-shell/added-toast";
import { QuickAdd } from "@/components/now-playing/quick-add";
import { Often } from "@/components/often";
import { Sheet } from "@/components/sheet";

/** The search that adds a song, over the player (#189). It outlives the song, so the app shell holds it. */
export function AddSheet({ guildId, open, onClose }: { guildId: string; open: boolean; onClose: () => void }) {
  // The button that opened it may be gone, with the song or with the player that folded: focus goes on to what is left.
  useEffect(
    () => () => {
      setTimeout(() => {
        if (document.activeElement !== document.body) return;
        const left =
          document.querySelector<HTMLElement>('[data-testid="phone-player"]:not([inert])') ??
          document.querySelector<HTMLElement>("[data-unfold]") ??
          document.querySelector<HTMLElement>("main");
        left?.focus({ preventScroll: true });
      });
    },
    [],
  );
  const place = useId();
  return (
    <Sheet open={open} title="เพิ่มเพลง" tall onClose={onClose}>
      <QuickAdd
        guildId={guildId}
        place={place}
        top
        idle={(play) => <Often guildId={guildId} limit={6} onPlay={play} />}
      />
      <AddedToast guildId={guildId} place={place} />
    </Sheet>
  );
}
