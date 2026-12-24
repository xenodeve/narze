"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Home } from "@/components/home/lazy";
import { useUserId } from "@/lib/session";
import { isWide, useWide } from "@/lib/use-wide";

interface WideProps {
  guildId: string;
  userId: string;
}

let Wide: typeof import("./wide").WideGuild | undefined;
const loadWide = () =>
  import("./wide").then((m) => {
    Wide = m.WideGuild;
  });
// Here by the time the session is known, as when it was part of this page's own code.
if (typeof window !== "undefined" && isWide()) loadWide().catch(() => {});

/**
 * The page of a wide screen, which a phone does not load (#209). Not next/dynamic: React may hold what a
 * Suspense boundary waited for back for 300 ms, and the Queue beside it can be used meanwhile.
 */
function WidePage(props: WideProps) {
  const [ready, setReady] = useState(Wide !== undefined);
  const [error, setError] = useState<unknown>();
  useEffect(() => {
    if (!ready) loadWide().then(() => setReady(true), setError);
  }, [ready]);
  if (error) throw error;
  return ready && Wide ? <Wide {...props} /> : null;
}

/**
 * One Guild's page: Now Playing for a signed-in member on a wide screen (./wide). A phone has Home here, for
 * this server: a playing song has the app shell's player over the whole page (#188), and Home is what it folds
 * away to show. Home also says when something is wrong with the Bot; a wide screen goes past it to this page
 * (#186), so the page says it too.
 */
export function GuildView({ guildId }: { guildId: string }) {
  const userId = useUserId();
  const wide = useWide();
  // Folding the player there changes only the address: it is Home itself then, for whatever server is picked.
  const home = usePathname() === "/";
  if (!userId) return null;
  return wide ? <WidePage guildId={guildId} userId={userId} /> : <Home guildId={home ? undefined : guildId} />;
}
