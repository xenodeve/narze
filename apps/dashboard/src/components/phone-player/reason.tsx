import { LockIcon } from "@/components/controls/parts";
import { REASON_TH } from "@/lib/control";
import type { Permission } from "@/lib/use-player";
import styles from "./phone-player.module.css";

/** Why this user cannot control playback, where the buttons would be. */
export function Reason({ permission, testId }: { permission: Permission; testId?: string }) {
  return (
    <p role="status" className={styles.lock} data-testid={testId}>
      <LockIcon />
      {REASON_TH[permission.reason] ?? permission.reason}
    </p>
  );
}
