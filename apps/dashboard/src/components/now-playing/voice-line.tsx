import type { PlayerState } from "@narze/shared";
import type { VoiceStatus } from "@/lib/use-player";

const VOICE_TEXT = { reconnecting: "เสียงหลุด กำลังต่อใหม่…", failed: "ต่อเสียงใหม่ไม่สำเร็จ ลองใช้ /join" } as const;

/**
 * What the page says of the voice connection. A song that is `recovering` waits for Lavalink (#209), which
 * the state says and a reload keeps; a voice drop (spec #28) comes as an event.
 */
export const voiceOf = (state: PlayerState | null, voice: VoiceStatus): VoiceStatus =>
  state?.recovering && state.current ? "reconnecting" : voice;

/** A voice drop, playing or idle. */
export function VoiceLine({ voice }: { voice: VoiceStatus }) {
  if (!voice) return null;
  return (
    <p className="by" data-testid="voice-status" role="status">
      {VOICE_TEXT[voice]}
    </p>
  );
}
