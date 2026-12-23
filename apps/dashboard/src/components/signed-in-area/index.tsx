"use client";

import type { ReactNode } from "react";
import { BotStatusCard } from "@/components/bot-status-card";
import { ServerList } from "@/components/server-list";
import { useSession } from "@/lib/session";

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
        <ServerList userId={session.userId} />
      </div>
    </>
  );
}
