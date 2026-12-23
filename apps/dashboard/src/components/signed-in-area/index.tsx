"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { SignInPrompt } from "@/components/account";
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

/** What only a signed-in user sees on the home page. */
export function SignedInArea() {
  const session = useSession();
  if (session.status === "signed-out")
    return <SignInPrompt>เข้าสู่ระบบด้วย Discord แล้วจะเห็นเซิร์ฟเวอร์ที่คุณกับบอทอยู่ด้วยกัน</SignInPrompt>;
  return session.status === "signed-in" ? <Servers userId={session.userId} /> : null;
}
