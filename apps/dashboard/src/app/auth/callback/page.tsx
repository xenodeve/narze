"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { extra } from "@/components/part";
import { BACKEND_URL } from "@/lib/config";
import { announceSignIn, takeReturnUrl } from "@/lib/session";
import { getSupabase } from "@/lib/supabase";
import styles from "./callback.module.css";

// The avatar faces the user on this waiting/failed screen (DESIGN.md §2 rule 7); canvas, client-only.
const BotAvatar = extra(dynamic(() => import("bot-avatars").then((m) => m.BotAvatar), { ssr: false }));

/**
 * Where Supabase Auth returns after Discord. Exchanges the PKCE code (a code minted for another
 * browser, or a tampered one, fails here) and hands the Discord token to the Backend once so it can
 * store the guild list. A sign-in that fails leaves no session behind.
 */
async function completeSignIn(): Promise<void> {
  const params = new URLSearchParams(window.location.search);
  const code = params.get("code");
  if (!code) throw new Error(params.get("error_description") ?? "missing code");
  const supabase = await getSupabase();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error || !data.session) throw error ?? new Error("no session");
  const sync = await fetch(`${BACKEND_URL}/api/me/sync`, {
    method: "POST",
    headers: { authorization: `Bearer ${data.session.access_token}`, "content-type": "application/json" },
    body: JSON.stringify({ providerToken: data.session.provider_token }),
  }).catch(() => null);
  if (!sync?.ok) {
    // This browser only: a sign-in that failed here must not end the user's other sessions.
    await supabase.auth.signOut({ scope: "local" });
    throw new Error(`sync failed: ${sync?.status ?? "no answer"}`);
  }
}

/**
 * Tells the page that asked for the sign-in how it went. A popup then closes; a full-page sign-in
 * goes back to the page it started from. Resolves to that page when the failure is shown here, else
 * to null.
 */
async function finish(): Promise<string | null> {
  const ok = await completeSignIn().then(
    () => true,
    () => false,
  );
  announceSignIn(ok ? "signed-in" : "failed");
  const opener = window.opener as Window | null;
  if (opener && !opener.closed) {
    window.close();
    return null;
  }
  const back = takeReturnUrl(ok);
  if (!ok) return back;
  window.location.replace(back);
  return null;
}

/** Once per page load: a code can be exchanged only once, and dev StrictMode runs effects twice. */
let attempt: Promise<string | null> | undefined;

export default function AuthCallback() {
  const [retryUrl, setRetryUrl] = useState<string | null>(null);

  useEffect(() => {
    attempt ??= finish();
    void attempt.then(setRetryUrl);
  }, []);

  return (
    <main className={styles.main}>
      <div className={styles.box}>
        <div className={styles.avatar} aria-hidden="true">
          <BotAvatar type="clover" size={88} state={retryUrl === null ? "working" : "sleeping"} headphones />
        </div>
        {retryUrl === null ? (
          <p role="status" className={styles.text}>
            กำลังเข้าสู่ระบบ…
          </p>
        ) : (
          <div role="alert" className={styles.box}>
            <h1 className={styles.title}>เข้าสู่ระบบไม่สำเร็จ</h1>
            <p className={styles.text}>คุณอาจกดยกเลิกใน Discord ลิงก์หมดอายุ หรือการเชื่อมต่อมีปัญหา</p>
            <a className={styles.link} href={retryUrl}>
              กลับไปเข้าสู่ระบบอีกครั้ง
            </a>
          </div>
        )}
      </div>
    </main>
  );
}
