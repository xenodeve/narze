"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { floating } from "@/components/part";
import { usePresence } from "@/lib/use-presence";
import { offerVoiceChannel } from "@/lib/voice-channel";

// Only an owner who has something to choose needs it (#187).
const VoicePicker = floating(
  dynamic(() => import("@/components/controls/voice-picker").then((m) => m.VoicePicker), {
    ssr: false,
  }),
);

/** An owner with no Player chooses where the Bot goes: before the first song, or when it turns out to be needed. */
export function VoiceChoice({ guildId }: { guildId: string }) {
  const [channel, setChannel] = useState<{ id: string; name: string } | null>(null);
  const [picking, setPicking] = useState(false);
  // Stays mounted while it fades out (#174).
  const picker = usePresence(picking || null);
  /** The song that waits for an answer. */
  const answer = useRef<((id: string | null) => void) | null>(null);
  const settle = (id: string | null) => {
    setPicking(false);
    answer.current?.(id);
    answer.current = null;
  };
  useEffect(
    () =>
      offerVoiceChannel(guildId, {
        chosen: channel?.id ?? null,
        ask: () => {
          answer.current?.(null);
          setPicking(true);
          return new Promise((resolve) => {
            answer.current = resolve;
          });
        },
      }),
    [guildId, channel],
  );
  useEffect(() => () => answer.current?.(null), []);

  return (
    <div>
      <button type="button" className="btn" onClick={() => setPicking(true)}>
        {channel ? `ห้อง: ${channel.name}` : "เลือกห้องเสียง"}
      </button>
      {picker.value ? (
        <VoicePicker
          open={picker.open}
          guildId={guildId}
          onClose={() => settle(null)}
          onPick={(picked) => {
            setChannel(picked);
            settle(picked.id);
          }}
        />
      ) : null}
    </div>
  );
}
