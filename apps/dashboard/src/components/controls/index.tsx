"use client";

import { RefreshIcon, RepeatIcon, RepeatOne01Icon, ShuffleIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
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
  /** With the field that adds a song. */
  canAdd: boolean;
}

/** Playback controls (#101). Optimistic where the result is predictable; reverts when the server refuses. */
export function Controls({ guildId, state, permission, canAdd }: ControlsProps) {
  const { paused, message, run, togglePause } = usePlayback(guildId, state);
  const disabled = !permission.canControl;
  const playing = Boolean(state?.current);
  const loop = state?.loop ?? "off";
  const short = (state?.queue.length ?? 0) < 2;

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
        <fieldset className={styles.transport}>
          <legend className="sr-only">ควบคุมการเล่น</legend>
          <div className={styles.row}>
            <button
              type="button"
              className={styles.icon}
              onClick={() => void run({ action: "shuffle" })}
              disabled={disabled || short}
              aria-label="สลับคิว"
              title={short ? "สลับได้เมื่อคิวมีอย่างน้อย 2 เพลง" : "สลับลำดับคิว"}
            >
              <HugeiconsIcon icon={ShuffleIcon} size={20} strokeWidth={1.75} aria-hidden="true" />
            </button>
            {/* ↺, not |◀: it restarts this track; there is no previous one (spec #107). */}
            <button
              type="button"
              className={styles.icon}
              onClick={() => void run({ action: "previous" })}
              disabled={disabled}
              aria-label="เริ่มเพลงนี้ใหม่"
              title="เริ่มเพลงนี้ใหม่"
            >
              <HugeiconsIcon icon={RefreshIcon} size={20} strokeWidth={1.75} aria-hidden="true" />
            </button>
            <PauseButton paused={paused} onClick={togglePause} disabled={disabled} />
            <SkipButton onClick={() => void run({ action: "skip" })} disabled={disabled} />
            <button
              type="button"
              className={styles.icon}
              onClick={() => void run({ action: "loop", mode: null })}
              disabled={disabled}
              aria-pressed={loop !== "off"}
              aria-label={LOOP_LABEL[loop]}
              title={LOOP_LABEL[loop]}
            >
              <HugeiconsIcon
                icon={loop === "track" ? RepeatOne01Icon : RepeatIcon}
                size={20}
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </button>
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
