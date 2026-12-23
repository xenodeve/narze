"use client";

import Link from "next/link";
import { useState } from "react";
import { useCurrent } from "@/components/app-shell/main-nav";
import { initial } from "@/lib/format";
import { signIn, signOut, useSession } from "@/lib/session";
import styles from "./account.module.css";

/**
 * Sign In with Discord (#176): the top bar's, and the one every "sign in first" prompt carries, so
 * a prompt is never a dead end.
 */
export function SignInButton() {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const start = async () => {
    setBusy(true);
    setFailed(false);
    try {
      await signIn();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={styles.account}>
      {failed ? (
        <span role="alert" className={styles.error}>
          เปิดหน้าเข้าสู่ระบบไม่ได้
        </span>
      ) : null}
      <button type="button" className={styles.primary} onClick={() => void start()} disabled={busy}>
        เข้าสู่ระบบด้วย Discord
      </button>
    </div>
  );
}

/** A "sign in first" message with its button (#176). */
export function SignInPrompt({ children }: { children: string }) {
  return (
    <div className={styles.prompt}>
      <p role="status">{children}</p>
      <SignInButton />
    </div>
  );
}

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

/** Top-right account control: Sign In with Discord, or who is signed in, leading to Settings (#185). */
export function Account() {
  const session = useSession();
  const current = useCurrent("settings", "/settings");

  if (session.status === "loading") return <span className={styles.placeholder} aria-hidden="true" />;

  if (session.status === "signed-out") return <SignInButton />;

  return (
    <Link
      className={styles.who}
      href="/settings"
      prefetch={false}
      aria-label={`ตั้งค่าและบัญชี ${session.user.name}`}
      aria-current={current}
    >
      <Face user={session.user} size={28} />
      <span className={styles.name} data-testid="account-name">
        {session.user.name}
      </span>
    </Link>
  );
}
