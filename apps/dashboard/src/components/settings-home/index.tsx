"use client";

import { isAtLeast } from "@narze/shared";
import Link from "next/link";
import type { ReactNode } from "react";
import { Face, SignInPrompt, SignOutButton } from "@/components/account";
import { GuildIcon } from "@/components/guild-icon";
import { LoadError } from "@/components/load-error";
import { SkeletonRows } from "@/components/skeleton";
import { useAdminRole } from "@/lib/admin";
import { useSession } from "@/lib/session";
import { retryGuilds, useGuilds } from "@/lib/use-guilds";
import styles from "./settings-home.module.css";

/** Settings (#185): the account, each server's own settings, and the admin area for Admins. */
export function SettingsHome() {
  const session = useSession();
  // Listed for Admins only (#110); the Backend refuses everyone else anyway.
  const role = useAdminRole();
  if (session.status === "loading") return null;
  if (session.status === "signed-out") {
    return <SignInPrompt>เข้าสู่ระบบด้วย Discord ก่อน แล้วจะเห็นการตั้งค่าของคุณ</SignInPrompt>;
  }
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
