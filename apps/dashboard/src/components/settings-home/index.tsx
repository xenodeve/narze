"use client";

import { ArrowRight01Icon, Home01Icon, LayoutTwoRowIcon, MusicNote01Icon } from "@hugeicons/core-free-icons";
import { isAtLeast } from "@narze/shared";
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { Face, SignOutButton } from "@/components/account";
import { GuildIcon } from "@/components/guild-icon";
import { Icon } from "@/components/icon";
import { LoadError } from "@/components/load-error";
import { SkeletonRows } from "@/components/skeleton";
import { SongSharing } from "@/components/song-sharing";
import { useAdminRole } from "@/lib/admin";
import { useCurrentGuild } from "@/lib/current-guild";
import { useSession } from "@/lib/session";
import { type SongLayout, setSongLayout, useSongLayout } from "@/lib/song-layout";
import { retryGuilds, useGuilds } from "@/lib/use-guilds";
import styles from "./settings-home.module.css";

/** Settings (#185): the song page's layout (#199), my privacy (#195), each server's own settings, the account, and the admin area for Admins. */
export function SettingsHome() {
  const session = useSession();
  // Listed for Admins only (#110); the Backend refuses everyone else anyway.
  const role = useAdminRole();
  if (session.status !== "signed-in") return null;
  return (
    <div className={styles.page}>
      <h1 className="ptitle">ตั้งค่า</h1>
      <section aria-labelledby="layout-title" className={styles.wideOnly}>
        <h2 id="layout-title">หน้าเพลงแบบไหน</h2>
        <LayoutChoice userId={session.userId} />
      </section>
      <section aria-labelledby="privacy-title">
        <h2 id="privacy-title">ความเป็นส่วนตัว</h2>
        <SongSharing key={session.userId} />
        <p className="by">
          ปิดแล้ว ชื่อคุณจะไม่ขึ้นในเพลงล่าสุดกับประวัติด้วย แต่เพลงที่กำลังเล่น เพลงในคิว และเซสชันที่ฟังด้วยกัน บอกชื่อคนขอเสมอ
        </p>
      </section>
      <section aria-labelledby="servers-title">
        <h2 id="servers-title">ตั้งค่าเซิร์ฟเวอร์</h2>
        <Servers userId={session.userId} />
      </section>
      <section aria-labelledby="account-title">
        <h2 id="account-title">บัญชี</h2>
        <div className={styles.account}>
          <Face user={session.user} size={44} />
          <span className="tx">
            <b>{session.user.name}</b>
            <small>เข้าสู่ระบบด้วย Discord</small>
          </span>
          <SignOutButton />
        </div>
      </section>
      {role !== "loading" && isAtLeast(role, "admin") ? (
        <section aria-labelledby="bot-title">
          <h2 id="bot-title">ดูแลบอท</h2>
          <ul>
            <Row href="/admin" name="แอดมิน" meta="สถิติ เซิร์ฟเวอร์ ผู้ใช้ และ Log ของบอท" />
          </ul>
        </section>
      ) : null}
    </div>
  );
}

const LAYOUTS: Array<{ value: SongLayout; name: string; meta: string; icon: ComponentProps<typeof Icon>["icon"] }> = [
  { value: "sheet", name: "แผ่นเลื่อน", meta: "ปกเพลงใหญ่ตรงกลาง คิวอยู่ข้าง ๆ และซ่อนได้", icon: MusicNote01Icon },
  { value: "split", name: "จอแบ่งครึ่ง", meta: "เพลง คิว และเพิ่มเพลง เห็นพร้อมกันทั้งหมด", icon: LayoutTwoRowIcon },
  { value: "rooms", name: "รวมห้อง", meta: "พักหรือข้ามเพลงของทุกเซิร์ฟเวอร์ได้จากหน้าเดียว", icon: Home01Icon },
];

/** The song page's layout on a wide screen (#199). CSS hides it on a phone, which has its own player. */
function LayoutChoice({ userId }: { userId: string }) {
  const layout = useSongLayout();
  const current = useCurrentGuild(userId);
  const guild = current.status === "ready" ? current.guild : null;
  return (
    <>
      <p className="sub">เปลี่ยนเฉพาะหน้าเพลง หน้าค้นหาและประวัติเหมือนเดิม</p>
      <div role="radiogroup" aria-labelledby="layout-title" className={styles.layouts}>
        {LAYOUTS.map(({ value, name, meta, icon }) => (
          <label key={value}>
            <input
              type="radio"
              name="song-layout"
              value={value}
              checked={layout === value}
              onChange={() => setSongLayout(value)}
            />
            <Icon icon={icon} size={24} />
            <span className="tx">
              <b>{name}</b>
              <small>{meta}</small>
            </span>
          </label>
        ))}
      </div>
      <Link className="btn ink" href={guild ? `/guilds/${guild.id}` : "/"}>
        เปิดหน้าเพลง
      </Link>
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
    return <p className="empty enter">ยังไม่มีเซิร์ฟเวอร์ที่คุณกับบอทอยู่ด้วยกัน</p>;
  }
  return (
    <ul className="enter">
      {view.guilds.map((g) => (
        <Row
          key={g.id}
          href={`/guilds/${g.id}/settings`}
          name={g.name}
          icon={<GuildIcon guildId={g.id} name={g.name} iconUrl={g.iconUrl} size={44} />}
        />
      ))}
    </ul>
  );
}

function Row({ href, name, meta, icon }: { href: string; name: string; meta?: string; icon?: ReactNode }) {
  return (
    <li className="row">
      <Link className="hit" href={href}>
        {icon}
        <span className="tx">
          <b>{name}</b>
          {meta ? <small>{meta}</small> : null}
        </span>
        <Icon icon={ArrowRight01Icon} />
      </Link>
    </li>
  );
}
