"use client";

import dynamic from "next/dynamic";
import { usePathname, useRouter, useSelectedLayoutSegments } from "next/navigation";
import { type ReactNode, useLayoutEffect, useState } from "react";
import { Account } from "@/components/account";
import { LoadError } from "@/components/load-error";
import { extra, floating, inPlace } from "@/components/part";
import { QueueColumn } from "@/components/queue-column";
import { RoomList } from "@/components/room-list";
import { setCurrentGuild, useCurrentGuild } from "@/lib/current-guild";
import { useSession, useUserId } from "@/lib/session";
import { useSongLayout } from "@/lib/song-layout";
import { useGuilds } from "@/lib/use-guilds";
import { usePresence } from "@/lib/use-presence";
import { useWide } from "@/lib/use-wide";
import { AddedToast } from "./added-toast";
import styles from "./app-shell.module.css";
import { GuildSwitch, Head } from "./head";
import headStyles from "./head.module.css";
import { Landing } from "./landing";
import { BottomNav, SideNav } from "./main-nav";
import { Room, SHEET_MS } from "./room";

// Its own chunk: a signed-in user never downloads the sign-in page.
const SignIn = inPlace(dynamic(() => import("@/components/sign-in").then((m) => m.SignIn)));
// Only for a page of a server that is not the user's own.
const VisitedGuild = extra(dynamic(() => import("./visited-guild").then((m) => m.VisitedGuild), { ssr: false }));
// Only on a phone (#140), and loaded when it is first asked for (#212).
const ServerSheet = floating(dynamic(() => import("./server-sheet").then((m) => m.ServerSheet), { ssr: false }));

function Sidebar({
  userId,
  currentId,
  pathId,
  rooms,
}: {
  userId: string;
  currentId: string | undefined;
  pathId: string;
  rooms: boolean;
}) {
  const router = useRouter();
  const view = useGuilds(userId);
  const song = currentId ?? pathId;
  // All rooms needs no Current Guild, so it has an address of its own (#199).
  const allRooms = useSongLayout() === "rooms";
  return (
    <SideNav songHref={allRooms ? "/rooms" : song ? `/guilds/${song}` : "/"} foot={<Account named />}>
      {rooms ? (
        <nav aria-label="เซิร์ฟเวอร์ของคุณ">
          <h2 className="lead">เซิร์ฟเวอร์</h2>
          <RoomList
            guilds={view.status === "ready" ? view.guilds : []}
            currentId={currentId}
            onPick={(id) => {
              // At once, not on arrival: a pick that another page overtakes still changed the server, so
              // the mark and what the next page plays into agree.
              setCurrentGuild(id);
              router.push(`/guilds/${id}`);
            }}
          />
        </nav>
      ) : null}
    </SideNav>
  );
}

/**
 * App shell (#76, DESIGN.md §4): the main menu (#185) with the user's servers and account on the left
 * of a wide screen; on a phone (≤ 900px) the menu is at the bottom, and a top bar names the server. The
 * (app) layout renders it once, so it lives across page changes (#168). A server's page makes that
 * server the tab's Current Guild (#186), marked in the menu on every page. Its song and Queue (#187) are
 * here too, outside the part a page change replaces. A phone's player (#188) lies over all of it,
 * and what it covers cannot be reached.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const session = useSession();
  // Rendered once by the (app) layout (#168), so the Guild comes from the path, not from a page.
  const pathname = usePathname();
  const guildId = /^\/guilds\/([^/]+)/.exec(pathname)?.[1] ?? "";
  // The page itself: on a phone the address can change without it (phone-player).
  const page = useSelectedLayoutSegments().join("/");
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
  // The server picked here, while its own page is on the way: the player is that server's at once, as its name is.
  const [picked, setPicked] = useState<{ from: string; id: string } | null>(null);
  if (picked && picked.from !== pathname) setPicked(null);
  // What the playing bar and the Queue are of: the server whose page this is, else the current one.
  const room = picked?.id || guildId || (current.status === "ready" ? (current.guild?.id ?? "") : "");
  const its = guilds.status === "ready" ? guilds.guilds.find((g) => g.id === room) : undefined;
  const [covered, setCovered] = useState(false);
  const songPage = guildId !== "" && pathname === `/guilds/${guildId}`;
  // A layout that has the Queue and the controls of its own (#199): the shell must not show them twice.
  const layout = useSongLayout();
  const wide = useWide();
  const ownLayout = wide && (pathname === "/rooms" || (songPage && layout !== "sheet"));
  const [switching, setSwitching] = useState(false);
  const sheet = usePresence(switching || null, SHEET_MS).value;
  const change = (id: string) => {
    setSwitching(false);
    setCurrentGuild(id);
    // A server's own page has to follow; every other page stays where it is.
    if (!guildId || id === guildId) return;
    setPicked({ from: pathname, id });
    router.push(pathname.replace(guildId, id));
  };
  const visited =
    guildId && guilds.status === "ready" && !member ? <VisitedGuild key={guildId} guildId={guildId} /> : null;
  // The open player covers the top bar with a row of its own, which names the server too.
  const server = guild ? <GuildSwitch guild={guild} onOpen={() => setSwitching(true)} /> : visited;
  return (
    <div className={styles.shell}>
      {/* Here from the first paint, so the page under it does not jump; CSS hides it on a wide screen. */}
      {session.status === "signed-out" ? null : (
        <Head inert={covered}>
          {wide ? null : (
            <>
              {server}
              <span className={headStyles.account}>
                <Account />
              </span>
            </>
          )}
        </Head>
      )}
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
            <Sidebar
              userId={session.userId}
              currentId={guild?.id}
              pathId={guildId}
              // All rooms is that list already.
              rooms={!(ownLayout && layout === "rooms") && pathname !== "/rooms"}
            />
          ) : null}
          {/* Takes focus from whatever leaves with it (use-focus-handover). */}
          <main className={styles.content} tabIndex={-1} inert={covered}>
            {wide && visited ? <div className={styles.visited}>{visited}</div> : null}
            {/* Keyed by the page, so every page change (a new server included) enters with DESIGN.md's
                `page` motion; a search-param change (a tab) does not replay it (#172). */}
            <div key={page} className={styles.page} data-testid="page">
              {/* A press loads the page again, which also gets the new code after a deploy (#192). */}
              {session.status === "failed" ? <LoadError>โหลดบัญชีของคุณไม่ได้</LoadError> : children}
            </div>
          </main>
          {/* Its place is kept while the current server is not known yet, so the page does not jump. */}
          {wide && userId && !ownLayout && pathname !== "/settings" && (room || current.status === "loading") ? (
            <QueueColumn
              guildId={room}
              userId={userId}
              page={songPage ? "song" : pathname === "/search" ? "search" : "other"}
            />
          ) : null}
        </div>
      )}
      {userId && room ? (
        <Room
          guildId={room}
          userId={userId}
          playing={Boolean(its?.playing || its?.title)}
          arriving={picked !== null}
          songPage={songPage || ownLayout}
          server={server}
          onCover={setCovered}
        />
      ) : null}
      {!sheet || wide || guilds.status !== "ready" ? null : (
        <ServerSheet
          open={switching}
          onClose={() => setSwitching(false)}
          guilds={guilds.guilds}
          currentId={guild?.id}
          onPick={change}
        />
      )}
      {userId ? <Landing userId={userId} pathname={pathname} /> : null}
      {userId ? <AddedToast key={userId} guildId={room} /> : null}
      {session.status === "signed-in" ? <BottomNav inert={covered} /> : null}
    </div>
  );
}
