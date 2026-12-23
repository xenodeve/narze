"use client";

import Link from "next/link";
import { useState } from "react";
import { useCurrent } from "@/components/app-shell/main-nav";
import { initial } from "@/lib/format";
import { signOut, useSession } from "@/lib/session";
import styles from "./account.module.css";

/** The user's Discord picture, or their initial when they have none or it cannot load. */
export function Face({ user, size }: { user: { name: string; avatarUrl: string | null }; size: number }) {
  // The URL that failed, not a flag: a new picture gets a fresh try (as GuildIcon does).
  const [failed, setFailed] = useState<string | null>(null);
  const url = user.avatarUrl;
  return url && url !== failed ? (
    // biome-ignore lint/performance/noImgElement: a small avatar from Discord's CDN; next/image would add remote-pattern config for no gain
    <img className={styles.face} src={url} alt="" width={size} height={size} onError={() => setFailed(url)} />
  ) : (
    <span className={styles.face} style={{ width: size, height: size, fontSize: size * 0.42 }} aria-hidden="true">
      {initial(user.name)}
    </span>
  );
}

export function SignOutButton() {
  const [busy, setBusy] = useState(false);
  const leave = async () => {
    setBusy(true);
    try {
      await signOut();
    } catch {
      // A sign-out that fails leaves the session as it was; the button is ready to try again.
    } finally {
      setBusy(false);
    }
  };
  return (
    <button type="button" className={styles.ghost} onClick={() => void leave()} disabled={busy}>
      ออกจากระบบ
    </button>
  );
}

/**
 * Who is signed in, leading to Settings (#185): the picture at the end of a phone's top bar, or with the name
 * (`named`) a row of the left menu, where the row under it is the one marked as Settings. Signed out, the
 * page itself signs in (#192).
 */
export function Account({ named }: { named?: boolean }) {
  const session = useSession();
  const current = useCurrent("settings", "/settings");
  if (session.status !== "signed-in") return null;
  return (
    <Link
      className={named ? styles.row : `ib ${styles.who}`}
      href="/settings"
      prefetch={false}
      aria-label={`ตั้งค่าและบัญชี ${session.user.name}`}
      title={named ? session.user.name : undefined}
      aria-current={named ? undefined : current}
    >
      <Face user={session.user} size={named ? 24 : 32} />
      {named ? <span data-testid="account-name">{session.user.name}</span> : null}
    </Link>
  );
}
