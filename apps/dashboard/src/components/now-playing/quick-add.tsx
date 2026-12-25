"use client";

import dynamic from "next/dynamic";
import type { ReactNode } from "react";
import { inPlace } from "@/components/part";
import type { PlayTarget } from "@/components/select-server";
import { SkeletonRows } from "@/components/skeleton";
import { addSong } from "@/lib/add-song";

// Loaded when it is first shown: most visits only read the Queue (#140).
const CatalogSearch = inPlace(
  dynamic(() => import("@/components/catalog").then((m) => m.CatalogSearch), {
    ssr: false,
    loading: () => <SkeletonRows rows={3} />,
  }),
);

/**
 * The quick-add of spec #85: a search whose pick goes straight into this server's Queue. `idle` is what
 * it offers until something is typed.
 */
export function QuickAdd({
  guildId,
  idle,
  top,
  place,
}: {
  guildId: string;
  idle?: (play: (item: PlayTarget) => unknown) => ReactNode;
  /** Shows the best match as a card: where there is the room. */
  top?: boolean;
  /** Where it is said how it went (AddedToast), when not in the app shell. */
  place?: string;
}) {
  const add = (item: PlayTarget) => addSong({ id: guildId }, item, place);
  return <CatalogSearch guildId={guildId} onPlay={add} idle={idle?.(add)} top={top} />;
}
