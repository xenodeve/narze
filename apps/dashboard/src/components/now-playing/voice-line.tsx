import type { VoiceStatus } from "@/lib/use-player";
import styles from "./now-playing.module.css";

const VOICE_TEXT = { reconnecting: "เสียงหลุด กำลังต่อใหม่…", failed: "ต่อเสียงใหม่ไม่สำเร็จ ลองใช้ /join" } as const;

/** A voice drop (spec #28), playing or idle. */
export function VoiceLine({ voice }: { voice: VoiceStatus }) {
  if (!voice) return null;
  return (
    <p className={styles.label} data-testid="voice-status" role="status">
      {VOICE_TEXT[voice]}
    </p>
  );
}
