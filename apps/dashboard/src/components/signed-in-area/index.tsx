"use client";

import { useRouter } from "next/navigation";
import { type ReactNode, useEffect } from "react";
import { BotStatusCard } from "@/components/bot-status-card";
import { ServerList } from "@/components/server-list";
import { useCurrentGuild } from "@/lib/current-guild";
import { useSession } from "@/lib/session";

/** The servers to choose from. On a wide screen a chosen one is a click away in the left menu, so home leads to it (#186). */
function Servers({ userId }: { userId: string }) {
  const router = useRouter();
  const current = useCurrentGuild(userId);
  const guildId = current.status === "ready" ? current.guild?.id : undefined;
  useEffect(() => {
    // The width at which the bottom menu, with home in it, takes over (app-shell).
    if (guildId && !window.matchMedia("(max-width: 900px)").matches) router.replace(`/guilds/${guildId}`);
  }, [guildId, router]);
  return <ServerList userId={userId} />;
}

/**
 * Home, for a signed-in user. Nothing until the session is known: a signed-out visitor would see the
 * page flash before the sign-in page takes its place (#192).
 */
export function SignedInArea({ children }: { children: ReactNode }) {
  const session = useSession();
  if (session.status !== "signed-in") return null;
  return (
    <>
      {children}
      <div>
        <BotStatusCard />
        <Servers userId={session.userId} />
      </div>
    </>
  );
}
