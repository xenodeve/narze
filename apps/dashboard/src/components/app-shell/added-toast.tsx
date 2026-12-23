"use client";

import { useEffect } from "react";
import { Toast } from "@/components/toast";
import { clearAdded, forgetAdded, sayAt, useAdded } from "@/lib/add-song";
import { useUserId } from "@/lib/session";
import { useGuilds } from "@/lib/use-guilds";

/**
 * How adding a song went (#190), with its undo (#191). In the app shell, so it outlives the page that asked;
 * and in an open dialog, which nothing outside it can be drawn or pressed over, as its `place` (#207).
 */
export function AddedToast({ guildId, place }: { /** The server on screen. */ guildId: string; place?: string }) {
  const said = useAdded(place);
  const guilds = useGuilds(useUserId());
  useEffect(() => (place ? sayAt(place) : forgetAdded), [place]);
  // Named only when the user went to another server meanwhile.
  const elsewhere =
    said && said.guildId !== guildId && guilds.status === "ready"
      ? guilds.guilds.find((g) => g.id === said.guildId)?.name
      : undefined;
  return (
    <Toast
      message={
        said && {
          id: said.id,
          text: elsewhere ? `${elsewhere}: ${said.text}` : said.text,
          action: said.undo && { label: "เลิกทำ", run: said.undo },
        }
      }
      onDone={clearAdded}
    />
  );
}
