"use client";

import type { PlayerAction, PlayerState } from "@narze/shared";
import { useCallback, useEffect, useState } from "react";
import { type ControlAck, explain, sendCommand } from "./control";

/** Long enough to read why a command failed; then what it covered is back. */
const MESSAGE_MS = 5000;

/** For a row with no room of its own for the message. */
export function usePassingMessage(message: string | null, dismiss: () => void): void {
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(dismiss, MESSAGE_MS);
    return () => clearTimeout(timer);
  }, [message, dismiss]);
}

/**
 * Sends playback commands for one Guild (#101), for the song page, the playing bar and all rooms. Pausing is
 * optimistic and goes back when the server refuses; `message` is why the last command failed.
 */
export function usePlayback(guildId: string, state: PlayerState | null) {
  const [message, setMessage] = useState<string | null>(null);
  const [pausedOverride, setPausedOverride] = useState<boolean | null>(null);
  const paused = pausedOverride ?? state?.paused ?? false;

  // A new server state replaces the optimistic guess.
  // biome-ignore lint/correctness/useExhaustiveDependencies: any new server state (pause or revision) replaces the optimistic guess
  useEffect(() => setPausedOverride(null), [state?.paused, state?.revision]);

  const run = async (command: PlayerAction, revert?: () => void): Promise<ControlAck> => {
    setMessage(null);
    const ack = await sendCommand(guildId, command);
    if (!ack.ok) {
      revert?.();
      setMessage(explain(ack));
    }
    return ack;
  };

  const togglePause = () => {
    const next = !paused;
    setPausedOverride(next);
    void run({ action: next ? "pause" : "resume" }, () => setPausedOverride(null));
  };

  const dismiss = useCallback(() => setMessage(null), []);
  return { paused, message, run, togglePause, dismiss };
}
