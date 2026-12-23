"use client";

import type { PlayerAction, PlayerState } from "@narze/shared";
import { useState } from "react";
import { type ControlAck, REASON_TH } from "@/lib/control";
import { usePlayback } from "@/lib/use-playback";
import type { Permission } from "@/lib/use-player";
import { usePresence } from "@/lib/use-presence";
import styles from "./controls.module.css";
import { LockIcon, PauseButton, SkipButton, Volume } from "./parts";
import { VoicePicker } from "./voice-picker";

const LOOP_LABEL = { off: "วนซ้ำ: ปิด", track: "วนซ้ำ: เพลงนี้", queue: "วนซ้ำ: ทั้งคิว" } as const;

interface ControlsProps {
  guildId: string;
  state: PlayerState | null;
  permission: Permission;
}

/** Playback controls (#101). Optimistic where the result is predictable; reverts when the server refuses. */
export function Controls({ guildId, state, permission }: ControlsProps) {
  const { paused, message, run, togglePause } = usePlayback(guildId, state);
  const disabled = !permission.canControl;
  const playing = Boolean(state?.current);

  return (
    <div className={styles.controls} data-testid="controls" data-can-control={permission.canControl}>
      {disabled ? (
        <p className={styles.lock} role="status" data-testid="control-reason">
          <LockIcon />
          {REASON_TH[permission.reason] ?? permission.reason}
        </p>
      ) : null}
      {/* Nothing playing: no dead transport (#176), only adding a song (and picking the channel). */}
      {playing ? (
        <fieldset className={styles.row}>
          <legend className="sr-only">ควบคุมการเล่น</legend>
          <button
            type="button"
            className={styles.icon}
            onClick={() => void run({ action: "previous" })}
            disabled={disabled}
            aria-label="เริ่มเพลงนี้ใหม่"
            title="เริ่มเพลงนี้ใหม่"
          >
            {/* ↺, not |◀: it restarts this track; there is no previous one (spec #107). */}
            <svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16">
              <path
                d="M3.5 8a4.5 4.5 0 1 0 1.4-3.3M3.5 2.5v2.8h2.8"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
          <PauseButton paused={paused} onClick={togglePause} disabled={disabled} />
          <SkipButton onClick={() => void run({ action: "skip" })} disabled={disabled} />
          <button
            type="button"
            className={styles.pill}
            onClick={() => void run({ action: "loop", mode: null })}
            disabled={disabled}
            aria-pressed={(state?.loop ?? "off") !== "off"}
          >
            {LOOP_LABEL[state?.loop ?? "off"]}
          </button>
          <button
            type="button"
            className={styles.pill}
            onClick={() => void run({ action: "shuffle" })}
            disabled={disabled || (state?.queue.length ?? 0) < 2}
            title={(state?.queue.length ?? 0) < 2 ? "สลับได้เมื่อคิวมีอย่างน้อย 2 เพลง" : "สลับลำดับคิว"}
          >
            สลับคิว
          </button>
          <Volume state={state} run={run} disabled={disabled} />
        </fieldset>
      ) : null}
      <AddTrack
        guildId={guildId}
        disabled={disabled}
        run={run}
        canPickChannel={!playing && (permission.reason === "server-owner" || permission.reason === "bot-owner")}
      />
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

  const submit = async (next: boolean, voiceChannelId: string | null = target?.id ?? null) => {
    if (!query.trim()) return;
    setBusy(true);
    const ack = await run({ action: "play", query, next, voiceChannelId });
    setBusy(false);
    if (ack.ok) setQuery("");
    // The Bot is not in voice and neither is the user: let them choose where it should go (spec #86).
    else if (ack.error === "voice-channel-required") setPicking({ next });
  };

  return (
    <>
      <form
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
        <input
          id="add-query"
          className={styles.field}
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
          placeholder="ชื่อเพลง หรือวางลิงก์"
          disabled={disabled || busy}
          autoComplete="off"
        />
        <button
          type="button"
          className={styles.pill}
          disabled={disabled || busy || !query.trim()}
          onClick={() => void submit(true)}
        >
          เล่นต่อจากนี้
        </button>
        <button type="submit" className={styles.primaryPill} disabled={disabled || busy || !query.trim()}>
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
