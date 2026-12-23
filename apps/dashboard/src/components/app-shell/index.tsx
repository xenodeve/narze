"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { Account } from "@/components/account";
import { GuildIcon } from "@/components/guild-icon";
import { LoadError } from "@/components/load-error";
import { QueueColumn } from "@/components/queue-column";
import BranchedMenu from "@/components/vendor/branched-menu/BranchedMenu";
import { VoiceControl } from "@/components/voice";
import { setCurrentGuild, useCurrentGuild } from "@/lib/current-guild";
import { useSession, useUserId } from "@/lib/session";
import { useSongLayout } from "@/lib/song-layout";
import { useGuilds } from "@/lib/use-guilds";
import { useWide } from "@/lib/use-wide";
import { useVoiceSheetOpen } from "@/lib/voice";
import { AddedToast } from "./added-toast";
import styles from "./app-shell.module.css";
import { GuildSwitch } from "./guild-switch";
import { Landing } from "./landing";
import { BottomNav, SideNav } from "./main-nav";
import { Room } from "./room";

// Its own chunk: a signed-in user never downloads the sign-in page.
const SignIn = dynamic(() => import("@/components/sign-in").then((m) => m.SignIn));
// Only for a page of a server that is not the user's own.
const VisitedGuild = dynamic(() => import("./visited-guild").then((m) => m.VisitedGuild), { ssr: false });

/** Marks no row: BranchedMenu takes an empty `defaultActive` as "mark the first one". */
const NO_GUILD = "none";

function GuildNav({ userId, currentId }: { userId: string; currentId: string | undefined }) {
  const router = useRouter();
  const view = useGuilds(userId);
  const guilds = view.status === "ready" ? view.guilds : [];
  // BranchedMenu reads its items and active row once. It marks its own picks (and glides there),
  // so it is remounted only when the Current Guild changes some other way: Back, Forward, a link in
  // the content, or the top bar (#168, #172). A remount after its own pick would cut the glide short.
  const current = currentId ?? NO_GUILD;
  const shown = useRef(current);
  const [moves, setMoves] = useState(0);
  useLayoutEffect(() => {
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
      defaultActive={shown.current}
      onSelect={(value) => {
        shown.current = value;
        // At once, not on arrival: a pick that another page overtakes still changed the server, so
        // the mark, the name in the top bar and what the next page plays into all agree.
        setCurrentGuild(value);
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

function Sidebar({ userId, currentId, pathId }: { userId: string; currentId: string | undefined; pathId: string }) {
  const song = currentId ?? pathId;
  // All rooms needs no Current Guild, so it has an address of its own (#199).
  const rooms = useSongLayout() === "rooms";
  return (
    <SideNav songHref={rooms ? "/rooms" : song ? `/guilds/${song}` : "/"}>
      <nav aria-label="เซิร์ฟเวอร์ของคุณ" className={styles.nav}>
        <GuildNav userId={userId} currentId={currentId} />
      </nav>
    </SideNav>
  );
}

/**
 * App shell (#76, DESIGN.md §4): a sticky glass top bar, and the main menu (#185) on the left, or at
 * the bottom at ≤ 900px. The left one lists the user's servers in the supplied BranchedMenu. The
 * (app) layout renders it once, so it lives across page changes (#168). A server's page makes that
 * server the tab's Current Guild (#186), whose name the top bar shows on every page. Its song and
 * Queue (#187) are here too, outside the part a page change replaces. A phone's player (#188) lies over
 * all of it but the top bar, and what it covers cannot be reached.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const session = useSession();
  // Rendered once by the (app) layout (#168), so the Guild comes from the path, not from a page.
  const pathname = usePathname();
  const guildId = /^\/guilds\/([^/]+)/.exec(pathname)?.[1] ?? "";
  const router = useRouter();
  const userId = useUserId();
  const guilds = useGuilds(userId);
  const current = useCurrentGuild(userId);
  // Only a server of the user's: an Admin may open any other by its address.
  const member = guilds.status === "ready" && guilds.guilds.some((g) => g.id === guildId);
  useLayoutEffect(() => {
    if (member) setCurrentGuild(guildId);
  }, [member, guildId]);
  // On a page of a server that is not theirs, the Current Guild's name would be the wrong one.
  const guild = current.status === "ready" && (member || !guildId) ? current.guild : null;
  // What the playing bar and the Queue are of: the server whose page this is, else the current one.
  const room = guildId || (current.status === "ready" ? (current.guild?.id ?? "") : "");
  const [covered, setCovered] = useState(false);
  const songPage = guildId !== "" && pathname === `/guilds/${guildId}`;
  // A layout that has the Queue and the controls of its own (#199): the shell must not show them twice.
  const layout = useSongLayout();
  const wide = useWide();
  const ownLayout = wide && (pathname === "/rooms" || (songPage && layout !== "sheet"));
  // Voice Commands go with the song: on its page, and in the player wherever that is open. One that is being
  // said, or whose answer is being read, outlives the song.
  const voiceOpen = useVoiceSheetOpen();
  const speakTo = guildId || (covered || voiceOpen ? room : "");
  const change = (id: string) => {
    setCurrentGuild(id);
    // A server's own page has to follow; every other page stays where it is.
    if (guildId && id !== guildId) router.push(pathname.replace(guildId, id));
  };
  return (
    <div className={styles.shell}>
      <header className={styles.bar} data-guild={guild ? "" : undefined}>
        <Link className={`mono ${styles.brand}`} href="/">
          NARZE · V7
        </Link>
        {guild ? <GuildSwitch guild={guild} onPick={change} /> : null}
        {guildId && guilds.status === "ready" && !member ? <VisitedGuild key={guildId} guildId={guildId} /> : null}
        <span className={styles.barEnd}>
          {speakTo && session.status === "signed-in" ? <VoiceControl key={speakTo} guildId={speakTo} /> : null}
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
        <div className={styles.body} data-menu={ownLayout ? "icons" : undefined}>
          {session.status === "signed-in" ? (
            <Sidebar userId={session.userId} currentId={guild?.id} pathId={guildId} />
          ) : null}
          {/* Takes focus from whatever leaves with it (use-focus-handover). */}
          <main className={styles.content} tabIndex={-1} inert={covered}>
            {/* Keyed by the path, so every page change (a new server included) enters with DESIGN.md's
                `page` motion; a search-param change (a tab) does not replay it (#172). */}
            <div key={pathname} className={styles.page} data-testid="page">
              {/* A press loads the page again, which also gets the new code after a deploy (#192). */}
              {session.status === "failed" ? <LoadError>โหลดบัญชีของคุณไม่ได้</LoadError> : children}
            </div>
          </main>
          {/* Its place is kept while the current server is not known yet, so the page does not jump. */}
          {userId && !ownLayout && (room || current.status === "loading") ? (
            <QueueColumn
              guildId={room}
              userId={userId}
              page={songPage ? "song" : pathname === "/search" ? "search" : "other"}
            />
          ) : null}
        </div>
      )}
      {userId && room ? (
        <Room key={room} guildId={room} userId={userId} songPage={songPage || ownLayout} onCover={setCovered} />
      ) : null}
      {userId ? <Landing userId={userId} pathname={pathname} /> : null}
      {/* Clear of the controls at the bottom of the song's page and of the phone's player. */}
      {userId ? <AddedToast key={userId} top={songPage || ownLayout || covered} /> : null}
      {session.status === "signed-in" ? <BottomNav inert={covered} /> : null}
    </div>
  );
}
