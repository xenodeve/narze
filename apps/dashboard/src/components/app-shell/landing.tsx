"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Toast, type ToastMessage, toastOf } from "@/components/toast";
import { useCurrentGuild } from "@/lib/current-guild";
import { takeLanding } from "@/lib/session";
import { useGuilds } from "@/lib/use-guilds";
import { useWide } from "@/lib/use-wide";

/**
 * Where the root page leads, decided once per visit to it, when the server list is known:
 * - right after signing in there (#193): the server where the user is in voice, else the Current
 *   Guild, on any screen, and a message on that server's page says why it opened;
 * - on any other visit (#186): the Current Guild on a wide screen, where the left menu has the
 *   servers; a phone stays on Home, until it is turned or unfolded into a wide screen.
 * With none of these the user stays and sees the server list. No other address ever leads away.
 * In the app shell, so the message outlives the page change and its live region is there before it.
 */
export function Landing({ userId, pathname }: { userId: string; pathname: string }) {
  const router = useRouter();
  const guilds = useGuilds(userId);
  const current = useCurrentGuild(userId);
  const wide = useWide();
  const decided = useRef(false);
  /** What to say once its page has opened; nothing if the user went elsewhere first. */
  const arrival = useRef<{ path: string; text: string } | null>(null);
  const [message, setMessage] = useState<ToastMessage | null>(null);
  const clear = useCallback(() => setMessage(null), []);

  useEffect(() => {
    if (pathname !== "/") {
      decided.current = false;
      // Signed in at another address, or left before the list came: this sign-in leads nowhere.
      takeLanding();
      if (arrival.current?.path === pathname) setMessage(toastOf(arrival.current.text));
      arrival.current = null;
      return;
    }
    if (decided.current || guilds.status !== "ready" || current.status !== "ready") return;
    const landing = takeLanding();
    decided.current = landing || wide;
    // One account is in one voice channel, but the Bot's word on it can be late: the first one then.
    const voice = landing ? guilds.guilds.find((g) => g.inVoice) : undefined;
    const guild = voice ?? current.guild;
    if (!guild || !(landing || wide)) return;
    const path = `/guilds/${guild.id}`;
    if (landing) {
      const why = voice ? "เพราะคุณอยู่ในห้องเสียงที่นั่น" : "เพราะเป็นเซิร์ฟเวอร์ที่คุณใช้ล่าสุด";
      arrival.current = { path, text: `เปิด ${guild.name} ${why}` };
    }
    router.replace(path);
  }, [pathname, guilds, current, router, wide]);

  return <Toast message={message} onDone={clear} />;
}
