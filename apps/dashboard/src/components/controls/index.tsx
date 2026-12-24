"use client";

import type { PlayerState } from "@narze/shared";
import { useFade } from "@/lib/use-fade";
import { useFocusHandover } from "@/lib/use-focus-handover";
import type { usePlayback } from "@/lib/use-playback";
import type { Permission } from "@/lib/use-player";
import styles from "./controls.module.css";
import { LockReason, Transport, Volume } from "./parts";

interface ControlsProps {
  state: PlayerState;
  permission: Permission;
  playback: ReturnType<typeof usePlayback>;
  /** The bigger play button, where the song has the page to itself. */
  big?: boolean;
}

/**
 * The buttons and the volume of the song that plays (#101), or why this user has none. Optimistic where
 * the result is predictable; reverts when the server refuses.
 */
export function Controls({ state, permission, playback, big }: ControlsProps) {
  const { message, run } = playback;
  const root = useFade<HTMLDivElement>(permission.canControl);
  useFocusHandover(root);

  return (
    <div ref={root} className={styles.controls} data-testid="controls" data-can-control={permission.canControl}>
      {permission.canControl ? (
        <>
          <Transport state={state} playback={playback} size={big ? "xl" : "lg"} />
          <Volume state={state} run={run} />
        </>
      ) : (
        <LockReason permission={permission} testId="control-reason" />
      )}
      {message ? (
        <p role="alert" className={`enter ${styles.message}`} data-testid="control-message">
          {message}
        </p>
      ) : null}
    </div>
  );
}
