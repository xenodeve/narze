"use client";

import { GridViewIcon, Layout3ColumnIcon, PanelRightIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { isAtLeast } from "@narze/shared";
import dynamic from "next/dynamic";
import Link from "next/link";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Face, SignOutButton } from "@/components/account";
import { GuildIcon } from "@/components/guild-icon";
import { LoadError } from "@/components/load-error";
import { SkeletonRows } from "@/components/skeleton";
import { useAdminRole } from "@/lib/admin";
import { saveSongSharing, songSharing } from "@/lib/history";
import { useSession } from "@/lib/session";
import { type SongLayout, setSongLayout, useSongLayout } from "@/lib/song-layout";
import { retryGuilds, useGuilds } from "@/lib/use-guilds";
import styles from "./settings-home.module.css";

// The supplied SquishSwitch for on/off settings (DESIGN.md), sized 38×22 to match Strata.
const SquishSwitch = dynamic(() => import("@/components/vendor/squish-switch/SquishSwitch"), { ssr: false });

/** Settings (#185): the account, my privacy (#195), the song page's layout (#199), each server's own settings, and the admin area for Admins. */
export function SettingsHome() {
  const session = useSession();
  // Listed for Admins only (#110); the Backend refuses everyone else anyway.
  const role = useAdminRole();
  if (session.status !== "signed-in") return null;
  return (
    <div className={styles.page}>
      <h1 className={styles.title}>ตั้งค่า</h1>
      <section aria-labelledby="account-title">
        <h2 id="account-title" className={styles.heading}>
          บัญชี
        </h2>
        <div className={styles.account}>
          <Face user={session.user} size={44} />
          <span className={styles.text}>
            <span className={styles.name}>{session.user.name}</span>
            <span className={styles.meta}>เข้าสู่ระบบด้วย Discord</span>
          </span>
          <SignOutButton />
        </div>
      </section>
      <section aria-labelledby="privacy-title">
        <h2 id="privacy-title" className={styles.heading}>
          ความเป็นส่วนตัว
        </h2>
        <Sharing key={session.userId} />
      </section>
      <section aria-labelledby="layout-title" className={styles.wideOnly}>
        <h2 id="layout-title" className={styles.heading}>
          หน้าเพลงแบบไหน
        </h2>
        <LayoutChoice />
      </section>
      <section aria-labelledby="servers-title">
        <h2 id="servers-title" className={styles.heading}>
          ตั้งค่าเซิร์ฟเวอร์
        </h2>
        <Servers userId={session.userId} />
      </section>
      {role !== "loading" && isAtLeast(role, "admin") ? (
        <section aria-labelledby="bot-title">
          <h2 id="bot-title" className={styles.heading}>
            ดูแลบอท
          </h2>
          <ul className={styles.rows}>
            <Row href="/admin" name="แอดมิน" meta="สถิติ เซิร์ฟเวอร์ ผู้ใช้ และ Log ของบอท" />
          </ul>
        </section>
      ) : null}
    </div>
  );
}

const LAYOUTS: Array<{ value: SongLayout; name: string; meta: string; icon: typeof GridViewIcon }> = [
  { value: "sheet", name: "แผ่นเลื่อน", meta: "ปกเพลงใหญ่ตรงกลาง คิวอยู่ข้าง ๆ และซ่อนได้", icon: PanelRightIcon },
  { value: "split", name: "จอแบ่งครึ่ง", meta: "เพลง คิว และเพิ่มเพลง เห็นพร้อมกันทั้งหมด", icon: Layout3ColumnIcon },
  { value: "rooms", name: "รวมห้อง", meta: "พักหรือข้ามเพลงของทุกเซิร์ฟเวอร์ได้จากหน้าเดียว", icon: GridViewIcon },
];

/** The song page's layout on a wide screen (#199). CSS hides it on a phone, which has its own player. */
function LayoutChoice() {
  const layout = useSongLayout();
  return (
    <div role="radiogroup" aria-labelledby="layout-title" className={styles.rows}>
      {LAYOUTS.map(({ value, name, meta, icon }) => (
        <label key={value} className={`${styles.row} ${styles.layout}`}>
          <input
            type="radio"
            name="song-layout"
            value={value}
            checked={layout === value}
            onChange={() => setSongLayout(value)}
          />
          <HugeiconsIcon icon={icon} size={24} strokeWidth={1.75} aria-hidden="true" />
          <span className={styles.text}>
            <span className={styles.name}>{name}</span>
            <span className={styles.meta}>{meta}</span>
          </span>
        </label>
      ))}
    </div>
  );
}

/** Whether others see which songs I played (#195). It shows what is saved, never a guess. */
function Sharing() {
  const [shared, setShared] = useState<boolean | "loading" | "failed">("loading");
  const [note, setNote] = useState<"saved" | "failed" | null>(null);
  const [attempt, setAttempt] = useState(0);
  const saving = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` asks again.
  useEffect(() => {
    let live = true;
    void songSharing().then((mine) => live && setShared(mine?.shared ?? "failed"));
    return () => {
      live = false;
    };
  }, [attempt]);
  if (shared === "loading") {
    return (
      <div role="status" aria-busy="true" aria-label="กำลังโหลดการตั้งค่าความเป็นส่วนตัว">
        <SkeletonRows rows={1} />
      </div>
    );
  }
  if (shared === "failed") {
    const retry = () => {
      setShared("loading");
      setAttempt((n) => n + 1);
    };
    return <LoadError onRetry={retry}>โหลดการตั้งค่าความเป็นส่วนตัวไม่ได้</LoadError>;
  }
  const change = async (next: boolean) => {
    // One save at a time, so the last answer is what is stored.
    if (saving.current) return;
    saving.current = true;
    setShared(next);
    setNote(null);
    const saved = await saveSongSharing({ shared: next });
    saving.current = false;
    setShared(saved?.shared ?? !next);
    setNote(saved ? "saved" : "failed");
  };
  return (
    <>
      <div className={styles.sharing}>
        <label htmlFor="song-sharing" className={styles.text}>
          <span className={styles.name}>แสดงชื่อฉันกับเพลงที่ฉันเปิด</span>
          <span className={styles.meta}>
            เปิด: คนในเซิร์ฟเวอร์เห็นชื่อคุณในเพลงล่าสุดกับประวัติ และเห็นเพลงที่คุณเปิดบ่อย
            <br />
            ปิด: เพลงยังขึ้นแต่ไม่มีชื่อ และไม่บอกเพลงที่คุณเปิดบ่อย
            <br />
            เพลงที่กำลังเล่น เพลงในคิว และเซสชันที่ฟังด้วยกัน บอกชื่อคนขอเสมอ
          </span>
        </label>
        <SquishSwitch
          id="song-sharing"
          checked={shared}
          onChange={(on: boolean) => void change(on)}
          ariaLabel="แสดงชื่อฉันกับเพลงที่ฉันเปิด"
          width={38}
          height={22}
          radius={11}
          trackColor="var(--fill)"
          trackOnColor="var(--accent)"
        />
      </div>
      {note === "saved" ? (
        <p role="status" className={styles.meta}>
          บันทึกแล้ว
        </p>
      ) : null}
      {note === "failed" ? (
        <p role="alert" className={styles.error}>
          บันทึกไม่สำเร็จ ลองอีกครั้ง
        </p>
      ) : null}
    </>
  );
}

function Servers({ userId }: { userId: string }) {
  const view = useGuilds(userId);
  if (view.status === "loading") {
    return (
      <div role="status" aria-busy="true" aria-label="กำลังโหลดรายชื่อเซิร์ฟเวอร์">
        <SkeletonRows rows={3} />
      </div>
    );
  }
  if (view.status === "failed") {
    return <LoadError onRetry={() => retryGuilds(userId)}>โหลดรายชื่อเซิร์ฟเวอร์ไม่ได้</LoadError>;
  }
  if (view.guilds.length === 0) {
    return <p className={styles.meta}>ยังไม่มีเซิร์ฟเวอร์ที่คุณกับบอทอยู่ด้วยกัน</p>;
  }
  return (
    <ul className={styles.rows}>
      {view.guilds.map((g) => (
        <Row
          key={g.id}
          href={`/guilds/${g.id}/settings`}
          name={g.name}
          icon={<GuildIcon guildId={g.id} name={g.name} iconUrl={g.iconUrl} size={32} />}
        />
      ))}
    </ul>
  );
}

function Row({ href, name, meta, icon }: { href: string; name: string; meta?: string; icon?: ReactNode }) {
  return (
    <li>
      <Link className={styles.row} href={href}>
        {icon}
        <span className={styles.text}>
          <span className={styles.name}>{name}</span>
          {meta ? <span className={styles.meta}>{meta}</span> : null}
        </span>
        <span className={styles.go} aria-hidden="true">
          →
        </span>
      </Link>
    </li>
  );
}
