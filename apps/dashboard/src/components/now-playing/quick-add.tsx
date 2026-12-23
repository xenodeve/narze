"use client";

import dynamic from "next/dynamic";
import { type ReactNode, useEffect, useId } from "react";
import type { PlayTarget } from "@/components/select-server";
import { SkeletonRows } from "@/components/skeleton";
import { addSong, sayAt, useAdded } from "@/lib/add-song";
import styles from "./side-panel.module.css";

export { ADDED } from "@/lib/add-song";

// Loaded when it is first shown: most visits only read the Queue (#140).
const CatalogSearch = dynamic(() => import("@/components/catalog").then((m) => m.CatalogSearch), {
  ssr: false,
  loading: () => <SkeletonRows rows={3} />,
});

/**
 * The quick-add of spec #85: a search whose pick goes straight into this server's Queue. `idle` is what
 * it offers until something is typed.
 */
export function QuickAdd({
  guildId,
  idle,
  fieldLast,
  top,
}: {
  guildId: string;
  idle?: (play: (item: PlayTarget) => void) => ReactNode;
  fieldLast?: boolean;
  /** Shows the best match as a card: where there is the room. */
  top?: boolean;
}) {
  const place = useId();
  useEffect(() => sayAt(place), [place]);
  const status = useAdded(place);
  const add = (item: PlayTarget) => void addSong({ id: guildId }, item, place);

  return (
    <>
      {status ? (
        <p role="status" className={status.ok ? styles.done : styles.error}>
          {status.text}
          {status.undo ? (
            <button type="button" className={styles.undo} onClick={status.undo}>
              เลิกทำ
            </button>
          ) : null}
        </p>
      ) : null}
      <CatalogSearch guildId={guildId} onPlay={add} idle={idle?.(add)} fieldLast={fieldLast} top={top} />
    </>
  );
}
