"use client";

import {
  Layout2RowIcon,
  MusicNote01Icon,
  RemoteControlIcon,
  Search01Icon,
  Tick02Icon,
  TimelineListIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { PHONE_MODES, type PhoneMode } from "@/lib/phone-mode";
import { BottomSheet } from "./bottom-sheet";
import styles from "./phone-player.module.css";

const ABOUT: Record<PhoneMode, { name: string; what: string; icon: typeof Search01Icon }> = {
  sheet: { name: "แผ่นเลื่อน", what: "ปกเพลงใหญ่ ดึงคิวขึ้นจากล่างจอ", icon: MusicNote01Icon },
  remote: { name: "รีโมต", what: "ปุ่มใหญ่ กดระหว่างเล่นเกม", icon: RemoteControlIcon },
  split: { name: "จอแบ่งครึ่ง", what: "คุมเพลงด้านบน คิวและค้นหาด้านล่าง", icon: Layout2RowIcon },
  timeline: { name: "เส้นเวลา", what: "เห็นว่าแต่ละเพลงเริ่มกี่โมง", icon: TimelineListIcon },
  search: { name: "ค้นหานำ", what: "ช่องค้นหาอยู่ล่างจอตลอด", icon: Search01Icon },
};

/** How the phone's player looks (#198), one press each. */
export function ModePicker({
  open,
  mode,
  failed,
  onPick,
  onClose,
}: {
  open: boolean;
  mode: PhoneMode;
  /** The last one picked did not load. */
  failed: boolean;
  onPick: (mode: PhoneMode) => void;
  onClose: () => void;
}) {
  return (
    <BottomSheet open={open} title="เลือกโหมด" onClose={onClose}>
      {/* A reload, as the bundler may keep a failed load for as long as the page is open. */}
      {failed ? (
        <p role="alert" className={styles.failed}>
          เปิดโหมดนี้ไม่ได้ โหลดหน้าใหม่แล้วลองอีกครั้ง
        </p>
      ) : null}
      <ul className={styles.choices}>
        {PHONE_MODES.map((value) => {
          const { name, what, icon } = ABOUT[value];
          return (
            <li key={value}>
              <button
                type="button"
                className={styles.choice}
                aria-current={mode === value || undefined}
                onClick={() => onPick(value)}
              >
                <HugeiconsIcon icon={icon} size={24} strokeWidth={1.75} aria-hidden="true" />
                <span className={styles.words}>
                  <b>{name}</b>
                  <small>{what}</small>
                </span>
                {mode === value ? (
                  <HugeiconsIcon icon={Tick02Icon} size={20} strokeWidth={1.75} aria-hidden="true" />
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>
    </BottomSheet>
  );
}
