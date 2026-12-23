"use client";

import type { PlayerAction, PlayerState } from "@narze/shared";
import dynamic from "next/dynamic";
import { useRef, useState } from "react";
import type { ControlAck } from "@/lib/control";
import { useFocusHandover } from "@/lib/use-focus-handover";
import type { usePlayback } from "@/lib/use-playback";
import type { Permission } from "@/lib/use-player";
import { usePresence } from "@/lib/use-presence";
import styles from "./controls.module.css";
import { LockReason, LoopButton, PauseButton, RestartButton, ShuffleButton, SkipButton, Volume } from "./parts";

// Only for an owner who chooses the voice channel (#187).
const VoicePicker = dynamic(() => import("./voice-picker").then((m) => m.VoicePicker), { ssr: false });

interface ControlsProps {
  guildId: string;
  state: PlayerState | null;
  permission: Permission;
  playback: ReturnType<typeof usePlayback>;
  /** With the field that adds a song. */
  canAdd: boolean;
}

/** Playback controls (#101). Optimistic where the result is predictable; reverts when the server refuses. */
export function Controls({ guildId, state, permission, playback, canAdd }: ControlsProps) {
  const { paused, message, run, togglePause } = playback;
  const disabled = !permission.canControl;
  const playing = Boolean(state?.current);
  const root = useRef<HTMLDivElement>(null);
  useFocusHandover(root);

  return (
    <div ref={root} className={styles.controls} data-testid="controls" data-can-control={permission.canControl}>
      {disabled ? <LockReason permission={permission} testId="control-reason" /> : null}
      {/* Nothing playing: no dead transport (#176), only adding a song (and picking the channel). */}
      {playing ? (
        <fieldset className={styles.transport}>
          <legend className="sr-only">ควบคุมการเล่น</legend>
          <div className={styles.row}>
            <ShuffleButton state={state} run={run} disabled={disabled} />
            <RestartButton onClick={() => void run({ action: "previous" })} disabled={disabled} />
            <PauseButton paused={paused} onClick={togglePause} disabled={disabled} />
            <SkipButton onClick={() => void run({ action: "skip" })} disabled={disabled} />
            <LoopButton state={state} run={run} disabled={disabled} />
          </div>
          <Volume state={state} run={run} disabled={disabled} />
        </fieldset>
      ) : null}
      {canAdd ? (
        <AddTrack
          guildId={guildId}
          disabled={disabled}
          run={run}
          canPickChannel={!playing && (permission.reason === "server-owner" || permission.reason === "bot-owner")}
        />
      ) : null}
      {message ? (
        <p role="alert" className={styles.message} data-testid="control-message">
          {message}
        </p>
      ) : null}
    </div>
  );
}

function AddTrack({
  guildId,
  disabled,
  run,
  canPickChannel,
}: {
  guildId: string;
  disabled: boolean;
  run: (command: PlayerAction) => Promise<ControlAck>;
  /** An owner with no Player may choose where the Bot goes before adding (spec #86). */
  canPickChannel: boolean;
}) {
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState<{ next: boolean } | null>(null);
  // Stays mounted while it fades out (#174).
  const picker = usePresence(picking);
  const [target, setTarget] = useState<{ id: string; name: string } | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const field = useRef<HTMLInputElement>(null);

  const submit = async (next: boolean, voiceChannelId: string | null = target?.id ?? null) => {
    if (busy || !query.trim()) return;
    setBusy(true);
    const ack = await run({ action: "play", query, next, voiceChannelId });
    setBusy(false);
    if (ack.ok) {
      setQuery("");
      // An empty field turns the buttons off. From a keyboard, focus goes on to the next song's name; a
      // tap keeps the on-screen keyboard away.
      if (form.current?.querySelector("button:focus-visible")) field.current?.focus();
    }
    // The Bot is not in voice and neither is the user: let them choose where it should go (spec #86).
    else if (ack.error === "voice-channel-required") setPicking({ next });
  };

  return (
    <>
      <form
        ref={form}
        className={styles.add}
        onSubmit={(e) => {
          e.preventDefault();
          void submit(false);
        }}
      >
        {canPickChannel ? (
          <button type="button" className={styles.pill} onClick={() => setPicking({ next: false })} disabled={disabled}>
            {target ? `ห้อง: ${target.name}` : "เลือกห้องเสียง"}
          </button>
        ) : null}
        <label className="sr-only" htmlFor="add-query">
          ชื่อเพลงหรือลิงก์
        </label>
        {/* While a song is on its way nothing here turns off, which would drop the focus (#189). */}
        <input
          ref={field}
          id="add-query"
          className={styles.field}
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
          placeholder="ชื่อเพลง หรือวางลิงก์"
          disabled={disabled}
          readOnly={busy}
          autoComplete="off"
        />
        <button
          type="button"
          className={styles.pill}
          disabled={disabled || !query.trim()}
          aria-disabled={busy || undefined}
          onClick={() => void submit(true)}
        >
          เล่นต่อจากนี้
        </button>
        <button
          type="submit"
          className={styles.primaryPill}
          disabled={disabled || !query.trim()}
          aria-disabled={busy || undefined}
        >
          เพิ่มคิว
        </button>
      </form>
      {picker.value ? (
        <VoicePicker
          open={picker.open}
          guildId={guildId}
          onClose={() => setPicking(null)}
          onPick={(channel) => {
            setPicking(null);
            setTarget(channel);
            // Picked after a failed add: retry it in the chosen channel. Picked up front: wait for a song.
            if (query.trim()) void submit(picking?.next ?? false, channel.id);
          }}
        />
      ) : null}
    </>
  );
}
