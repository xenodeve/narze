"use client";

import {
  LayoutTwoRowIcon,
  MusicNote01Icon,
  RemoteControlIcon,
  Search01Icon,
  Tick02Icon,
  TimelineListIcon,
} from "@hugeicons/core-free-icons";
import { Icon } from "@/components/icon";
import { Sheet } from "@/components/sheet";
import { PHONE_MODES, type PhoneMode } from "@/lib/phone-mode";
import styles from "./phone-player.module.css";

const ABOUT: Record<PhoneMode, { name: string; what: string; icon: typeof Search01Icon }> = {
  sheet: { name: "แผ่นเลื่อน", what: "ปกเพลงใหญ่ ดึงคิวขึ้นจากล่างจอ", icon: MusicNote01Icon },
  remote: { name: "รีโมต", what: "ปุ่มใหญ่ กดระหว่างเล่นเกม", icon: RemoteControlIcon },
  split: { name: "จอแบ่งครึ่ง", what: "คุมเพลงด้านบน คิวและชาร์ตด้านล่าง", icon: LayoutTwoRowIcon },
  timeline: { name: "เส้นเวลา", what: "เห็นว่าแต่ละเพลงเริ่มกี่โมง", icon: TimelineListIcon },
  search: { name: "ค้นหานำ", what: "ช่องค้นหาอยู่ล่างจอตลอด", icon: Search01Icon },
};

/** How the phone's player looks (#198), one press each. */
export function ModePicker({
  open,
  mode,
  asked,
  failed,
  onPick,
  onClose,
}: {
  open: boolean;
  mode: PhoneMode;
  /** The one pressed, while it loads: the mark is there already. */
  asked: PhoneMode | null;
  /** The last one picked did not load. */
  failed: boolean;
  onPick: (mode: PhoneMode) => void;
  onClose: () => void;
}) {
  return (
    <Sheet open={open} title="เลือกโหมด" onClose={onClose}>
      {/* A reload, as the bundler may keep a failed load for as long as the page is open. */}
      {failed ? (
        <p role="alert" className={`enter ${styles.message}`}>
          เปิดโหมดนี้ไม่ได้ โหลดหน้าใหม่แล้วลองอีกครั้ง
        </p>
      ) : null}
      <ul>
        {PHONE_MODES.map((value) => {
          const { name, what, icon } = ABOUT[value];
          const on = value === (asked ?? mode);
          return (
            <li key={value}>
              <button
                type="button"
                className={styles.choice}
                aria-current={on || undefined}
                onClick={() => onPick(value)}
              >
                <Icon icon={icon} size={24} />
                <span className="tx">
                  <b>{name}</b>
                  <small>{what}</small>
                </span>
                {on ? (
                  <span className={`ico ${asked ? "enter" : ""}`}>
                    <Icon icon={Tick02Icon} />
                  </span>
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>
    </Sheet>
  );
}
