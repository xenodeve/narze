"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Account } from "@/components/account";
import { GuildIcon } from "@/components/guild-icon";
import BranchedMenu from "@/components/vendor/branched-menu/BranchedMenu";
import { VoiceControl } from "@/components/voice";
import { useLastGuild } from "@/lib/last-guild";
import { useSession } from "@/lib/session";
import { useGuilds } from "@/lib/use-guilds";
import styles from "./app-shell.module.css";
import { BottomNav, SideNav } from "./main-nav";

// Its own chunk: a signed-in user never downloads the sign-in page.
const SignIn = dynamic(() => import("@/components/sign-in").then((m) => m.SignIn));

/** Marks no row: BranchedMenu takes an empty `defaultActive` as "mark the first one". */
const NO_GUILD = "none";

function GuildNav({ userId, activeGuildId }: { userId: string; activeGuildId: string }) {
  const router = useRouter();
  const view = useGuilds(userId);
  const guilds = view.status === "ready" ? view.guilds : [];
  // BranchedMenu reads its items and active row once. It marks its own picks (and glides there),
  // so it is remounted only when the page changes some other way: Back, Forward, or a link in the
  // content (#168, #172). A remount after its own pick would cut the glide short.
  const current = activeGuildId || NO_GUILD;
  const shown = useRef(current);
  const [moves, setMoves] = useState(0);
  useEffect(() => {
    if (current === shown.current) return;
    shown.current = current;
    setMoves((n) => n + 1);
  }, [current]);
  const key = `${guilds.map((g) => g.id).join(",")}|${moves}`;
  const items = [
    {
      label: "เซิร์ฟเวอร์",
      children: guilds.map((g) => ({
        value: g.id,
        label: g.name,
        icon: (
          <GuildIcon
            guildId={g.id}
            name={g.name}
            iconUrl={g.iconUrl}
            size={20}
            testId="nav-guild-icon"
            monogramTestId="nav-monogram"
          />
        ),
      })),
    },
  ];
  return (
    <BranchedMenu
      key={key}
      items={items}
      // What the menu last meant to show: a remount while its own pick is in flight (the guild
      // list arriving) keeps that pick instead of snapping back to the page being left.
      defaultActive={shown.current}
      onSelect={(value) => {
        shown.current = value;
        router.push(`/guilds/${value}`);
      }}
      color="var(--ink-2)"
      accentColor="var(--ink)"
      lineColor="var(--line)"
      width={216}
      rowHeight={44}
    />
  );
}

function Sidebar({ userId, guildId }: { userId: string; guildId: string }) {
  const last = useLastGuild(userId);
  const song = guildId || last?.id;
  return (
    <SideNav songHref={song ? `/guilds/${song}` : "/"}>
      <nav aria-label="เซิร์ฟเวอร์ของคุณ" className={styles.nav}>
        <GuildNav userId={userId} activeGuildId={guildId} />
      </nav>
    </SideNav>
  );
}

/**
 * App shell (#76, DESIGN.md §4): a sticky glass top bar, and the main menu (#185) on the left, or at
 * the bottom at ≤ 900px. The left one lists the user's servers in the supplied BranchedMenu. The
 * (app) layout renders it once, so it lives across page changes (#168).
 */
export function AppShell({ children }: { children: ReactNode }) {
  const session = useSession();
  // Rendered once by the (app) layout (#168), so the Guild comes from the path, not from a page.
  const pathname = usePathname();
  const guildId = /^\/guilds\/([^/]+)/.exec(pathname)?.[1] ?? "";
  return (
    <div className={styles.shell}>
      <header className={styles.bar}>
        <Link className={`mono ${styles.brand}`} href="/">
          NARZE · V7
        </Link>
        <span className={styles.barEnd}>
          {guildId && session.status === "signed-in" ? <VoiceControl key={guildId} guildId={guildId} /> : null}
          <Account />
        </span>
      </header>
      {/* Signed out, every address shows the sign-in page across the whole width and keeps its URL, so
          signing in lands where the visitor meant to go (#192). While the session loads, the
          sidebar's column stays reserved so the content does not jump. */}
      {session.status === "signed-out" ? (
        <main>
          <SignIn />
        </main>
      ) : (
        <div className={styles.body}>
          {session.status === "signed-in" ? <Sidebar userId={session.userId} guildId={guildId} /> : null}
          <main className={styles.content}>
            {/* Keyed by the path, so every page change (a new server included) enters with DESIGN.md's
                `page` motion; a search-param change (a tab) does not replay it (#172). */}
            <div key={pathname} className={styles.page} data-testid="page">
              {children}
            </div>
          </main>
        </div>
      )}
      {session.status === "signed-in" ? <BottomNav /> : null}
    </div>
  );
}
