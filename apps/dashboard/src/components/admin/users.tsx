"use client";

import type { AdminUser } from "@narze/shared";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Face } from "@/components/account";
import { Thinking } from "@/components/catalog/thinking";
import { formatTime } from "@/components/now-playing/seek";
import { SearchField } from "@/components/search-field";
import { getAdminSession, getAdminUser, getAdminUsers, useAdminRoom, useLoad } from "@/lib/admin";
import { thaiDateTime } from "@/lib/format";
import { sessionLength } from "@/lib/history";
import { moodFromArtwork } from "@/lib/mood";
import styles from "./admin.module.css";
import { PlayRows, SessionRows } from "./guilds";
import { AdminArea } from "./index";

/** Spec #114: everyone who listened or opened the Dashboard; the dots follow open tabs live. */
export function AdminUsers() {
  return <AdminArea>{() => <UserList />}</AdminArea>;
}

function UserList() {
  const [online, setOnline] = useState<Set<string> | null>(null);
  const [query, setQuery] = useState("");
  const list = useLoad(() => getAdminUsers(), "");
  useAdminRoom({ onPresence: useCallback((ids: string[]) => setOnline(new Set(ids)), []) });
  const users = useMemo(() => {
    if (typeof list !== "object" || list === null) return [];
    const q = query.trim().toLowerCase();
    return list.users
      .map((u): AdminUser => (online ? { ...u, online: online.has(u.discordId) } : u))
      .filter((u) => !q || u.name.toLowerCase().includes(q) || u.discordId.includes(q));
  }, [list, online, query]);

  if (list === null) return <Thinking label="กำลังโหลดผู้ใช้" />;
  if (list === "failed")
    return (
      <p role="alert" className={styles.error}>
        โหลดรายชื่อผู้ใช้ไม่สำเร็จ
      </p>
    );
  return (
    <>
      <h1 className="ptitle">ผู้ใช้</h1>
      <ul className={styles.cards}>
        <li className={styles.card}>
          <span className={styles.cardLabel}>ทั้งหมด</span>
          <span className={`num ${styles.cardValue}`}>{list.users.length}</span>
        </li>
        <li className={styles.card}>
          <span className={styles.cardLabel}>ใช้งานวันนี้</span>
          <span className={`num ${styles.cardValue}`}>{list.activeToday}</span>
        </li>
        <li className={styles.card}>
          <span className={styles.cardLabel}>อยู่บน Dashboard ตอนนี้</span>
          <span className={`num ${styles.cardValue}`}>{users.filter((u) => u.online).length}</span>
        </li>
      </ul>
      <SearchField value={query} onChange={setQuery} label="ค้นหาผู้ใช้" placeholder="ชื่อหรือ Discord ID" />
      <ul>
        {users.map((u) => (
          <li key={u.discordId} className={`row ${styles.wrap}`} data-testid="admin-user">
            <Link href={`/admin/users/${u.discordId}`} className="hit">
              <span className={styles.presence}>
                <Face user={u} size={44} />
                <span
                  className={styles.dot}
                  data-online={u.online}
                  role="img"
                  aria-label={u.online ? "อยู่บน Dashboard" : "ไม่ได้เปิด Dashboard"}
                />
              </span>
              <span className="tx">
                <b>{u.name}</b>
                <small className="num">
                  เล่น {u.plays} ครั้ง · {u.uniqueTracks} เพลงไม่ซ้ำ
                </small>
              </span>
            </Link>
            <span className="num by">{u.lastActiveAt ? `ล่าสุด ${thaiDateTime(u.lastActiveAt)}` : "ยังไม่เคยใช้งาน"}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Spec #114: one person — up to 500 tracks (last played first) and 500 sessions across servers. */
export function AdminUserPage({ id }: { id: string }) {
  return <AdminArea>{() => <UserDetail id={id} />}</AdminArea>;
}

function UserDetail({ id }: { id: string }) {
  const detail = useLoad(() => getAdminUser(id), id);
  if (detail === null) return <Thinking label="กำลังโหลดผู้ใช้" />;
  if (detail === "failed")
    return (
      <p role="alert" className={styles.error}>
        โหลดข้อมูลผู้ใช้ไม่สำเร็จ
      </p>
    );
  const { user } = detail;
  return (
    <>
      <header className={styles.guildHead}>
        <Face user={user ?? { name: id, avatarUrl: null }} size={56} />
        <div>
          <h1 className="ptitle">{user?.name ?? id}</h1>
          <p className="num by">
            <span className="mono">{id}</span>
            {user ? ` · เล่น ${user.plays} ครั้ง · ${user.uniqueTracks} เพลงไม่ซ้ำ` : ""}
          </p>
        </div>
      </header>
      <section className={styles.section}>
        <h2 className="lead">
          เพลงที่ฟัง <span className="num by">({detail.history.length})</span>
        </h2>
        {detail.history.length ? (
          <PlayRows plays={detail.history} testId="user-history" />
        ) : (
          <p className="empty" data-testid="user-history">
            ยังไม่มีประวัติการฟัง
          </p>
        )}
      </section>
      <section className={styles.section}>
        <h2 className="lead">
          เซสชัน <span className="num by">({detail.sessions.length})</span>
        </h2>
        {detail.sessions.length ? (
          <SessionRows sessions={detail.sessions} />
        ) : (
          <p className="empty">ยังไม่เคยอยู่ในเซสชันการฟัง</p>
        )}
      </section>
    </>
  );
}

/** Spec #112: any session — a hero tinted by the first track's artwork, the people, every track. */
export function AdminSessionPage({ id }: { id: string }) {
  return <AdminArea>{() => <SessionDetail id={id} />}</AdminArea>;
}

function SessionDetail({ id }: { id: string }) {
  const [tint, setTint] = useState<string | null>(null);
  const session = useLoad(() => getAdminSession(id), id);
  const artwork = typeof session === "object" && session ? session.tracks.find((t) => t.thumbnail)?.thumbnail : null;
  useEffect(() => {
    if (artwork) void moodFromArtwork(artwork).then(setTint);
  }, [artwork]);
  if (session === null) return <Thinking label="กำลังโหลดเซสชัน" />;
  if (session === "failed")
    return (
      <p role="alert" className={styles.error}>
        ไม่พบเซสชันนี้
      </p>
    );
  const minutes = Math.round(session.tracks.reduce((n, t) => n + t.durationMs, 0) / 60_000);
  return (
    <>
      <header className={styles.hero} style={tint ? { ["--artwork" as string]: tint } : undefined}>
        <p className="by">{thaiDateTime(session.startTime)}</p>
        <h1 className="ptitle">{session.guildName || "เซิร์ฟเวอร์ที่ไม่ทราบชื่อ"}</h1>
        <p className="num by">
          {session.tracks.length} เพลง · รวม {minutes} นาที · ยาว {sessionLength(session)}
        </p>
        <ul className={styles.people}>
          {session.participants.map((p) => (
            <li key={p.id} className={styles.person}>
              <Face user={p} size={24} />
              <Link href={`/admin/users/${p.id}`}>{p.name}</Link>
            </li>
          ))}
        </ul>
      </header>
      <table className={styles.table}>
        <caption className="by">เพลงในเซสชัน</caption>
        <thead>
          <tr>
            <th scope="col">เพลง</th>
            <th scope="col">ขอโดย</th>
            <th scope="col">ความยาว</th>
          </tr>
        </thead>
        <tbody>
          {session.tracks.map((t, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a session repeats tracks; rows are plays
            <tr key={`${t.playedAt}-${i}`}>
              <td>
                <span className="tx">
                  <b>{t.title}</b>
                  <small>{t.author}</small>
                </span>
              </td>
              <td>
                <span className={styles.person}>
                  <Face user={t.requester} size={24} />
                  {t.requester.name}
                </span>
              </td>
              <td className="num">{formatTime(t.durationMs)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
