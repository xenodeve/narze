"use client";

import type { Session, SupabaseClient } from "@supabase/supabase-js";
import { useSyncExternalStore } from "react";
import { setSocketUser } from "./socket";
import { getSupabase, hasStoredSession } from "./supabase";

export interface SessionUser {
  name: string;
  avatarUrl: string | null;
}

export type SessionView =
  | { status: "loading" }
  /** A session is stored, but the code that reads it could not be downloaded. */
  | { status: "failed" }
  | { status: "signed-out" }
  | { status: "signed-in"; userId: string; user: SessionUser; accessToken: string };

/** How a sign-in ended, as /auth/callback tells every open tab of this site. */
export type SignInResult = "signed-in" | "failed";

/**
 * A BroadcastChannel, not postMessage to the opener: a page with its own opener policy on the way
 * (Discord's login page has one) cuts the popup off from its opener for good (#192).
 */
const openResults = () => new BroadcastChannel("narze.sign-in");
let results: BroadcastChannel | undefined;

export function announceSignIn(result: SignInResult): void {
  const channel = openResults();
  channel.postMessage(result);
  channel.close();
}

const LOADING: SessionView = { status: "loading" };
const SIGNED_OUT: SessionView = { status: "signed-out" };
const FAILED: SessionView = { status: "failed" };

let view: SessionView = LOADING;
const listeners = new Set<() => void>();
let started = false;
let following: Promise<SupabaseClient> | undefined;

function publish(next: SessionView): void {
  view = next;
  setSocketUser(next.status === "signed-in" ? { userId: next.userId, accessToken: next.accessToken } : null);
  for (const listener of listeners) listener();
}

/** Display fields only; identity for every server decision comes from the Backend (ADR-0005). */
function toView(session: Session | null): SessionView {
  if (!session) return SIGNED_OUT;
  const meta = session.user.user_metadata as Record<string, unknown>;
  const claims = (meta.custom_claims ?? {}) as Record<string, unknown>;
  const name = [claims.global_name, meta.full_name].find((v): v is string => typeof v === "string" && v.length > 0);
  return {
    status: "signed-in",
    userId: session.user.id,
    accessToken: session.access_token,
    user: { name: name ?? "Discord", avatarUrl: typeof meta.avatar_url === "string" ? meta.avatar_url : null },
  };
}

/** The client, subscribed once to session changes (token refresh, sign-out in another tab). */
function follow(): Promise<SupabaseClient> {
  following ??= getSupabase().then((supabase) => {
    supabase.auth.onAuthStateChange((event, session) => {
      // The popup's client announces its session before the Backend has the server list, and before
      // the sign-in can still fail (#192). A signed-out tab waits for the callback's own message.
      if (event === "SIGNED_IN" && view.status === "signed-out") return;
      // It could not be renewed right now, and is still stored: `refresh` says so.
      if (event === "INITIAL_SESSION" && !session && hasStoredSession()) return;
      publish(toView(session));
    });
    return supabase;
  });
  // As in getSupabase: asked for again the next time.
  following.catch(() => {
    following = undefined;
  });
  return following;
}

async function refresh(): Promise<void> {
  const supabase = await follow();
  const { data, error } = await supabase.auth.getSession();
  // Such as a network that is down: the session is still stored, and a dead one is not.
  if (error && hasStoredSession()) throw error;
  publish(toView(data.session));
}

/** `refresh` for what nobody waits for. Never signed out when it fails: the session is still stored. */
function load(): void {
  refresh().catch(() => {
    if (view.status === "loading") publish(FAILED);
  });
}

function start(): void {
  if (started) return;
  started = true;
  fromRoot = returnedToRoot();
  // No stored session: show signed-out at once and never load the Supabase client for it.
  if (hasStoredSession()) load();
  else publish(SIGNED_OUT);
  results = openResults();
  results.addEventListener("message", (event: MessageEvent<SignInResult>) => {
    if (event.data === "signed-in") load();
    else fromRoot = false;
  });
}

function subscribe(listener: () => void): () => void {
  start();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useSession(): SessionView {
  return useSyncExternalStore(
    subscribe,
    () => view,
    () => LOADING,
  );
}

/** Who is signed in; empty while that is not known, and when nobody is. */
export function useUserId(): string {
  const session = useSession();
  return session.status === "signed-in" ? session.userId : "";
}

/** The current access token, for REST calls. */
export function currentAccessToken(): string | null {
  return view.status === "signed-in" ? view.accessToken : null;
}

/** sessionStorage key of the page a full-page sign-in started from. */
const RETURN_KEY = "narze.returnTo";

function rememberPage(): void {
  try {
    window.sessionStorage.setItem(RETURN_KEY, window.location.pathname + window.location.search);
  } catch {
    // Storage may be unavailable (private mode); signing in then ends on home.
  }
}

/** sessionStorage key: a full-page sign-in from the root page just succeeded. */
const LANDING_KEY = "narze.landing";

/** Whether /auth/callback just brought this tab back to the root page, signed in. Told once. */
function returnedToRoot(): boolean {
  try {
    const returned = window.sessionStorage.getItem(LANDING_KEY) !== null;
    window.sessionStorage.removeItem(LANDING_KEY);
    return returned;
  } catch {
    return false;
  }
}

/**
 * This tab's own sign-in, pressed on the root page, which has not led to a server yet (#193). Set at
 * the press: once the session is published it is too late, pages have already acted on it. A popup
 * that only looks closed keeps it: one that Discord cut off from this page may still sign in (#192).
 */
let fromRoot = false;

/** Whether the user just signed in from the root page of this tab; true at most once per sign-in. */
export function takeLanding(): boolean {
  const due = fromRoot;
  fromRoot = false;
  return due;
}

/**
 * Where a full-page sign-in started, once; home when unknown. Never an address on another site.
 * `signedIn`: it succeeded, so coming back to the root page leads on to a server (#193).
 */
export function takeReturnUrl(signedIn: boolean): string {
  try {
    const path = window.sessionStorage.getItem(RETURN_KEY);
    window.sessionStorage.removeItem(RETURN_KEY);
    const url = new URL(path ?? "/", window.location.origin);
    // The checked address itself, not the stored text: `//other.example` is another site.
    if (url.origin === window.location.origin) {
      // Nothing stored: a popup cut off from its opener, and it is the opener that leads on.
      if (signedIn && path !== null && url.pathname === "/") window.sessionStorage.setItem(LANDING_KEY, "1");
      return url.href;
    }
  } catch {
    // No storage, or not an address.
  }
  return "/";
}

/**
 * Waits for the popup's sign-in to end: signed in, cancelled (`signal`), or its window closed.
 * Rejects when the callback reports a failure.
 */
function ended(popup: Window | null, signal: AbortSignal): Promise<void> {
  const done = new AbortController();
  let poll: ReturnType<typeof setInterval> | undefined;
  let check = () => {};
  return new Promise<void>((resolve, reject) => {
    check = () => {
      if (view.status === "signed-in") resolve();
    };
    listeners.add(check);
    signal.addEventListener("abort", () => resolve(), { signal: done.signal });
    results?.addEventListener(
      "message",
      (event: MessageEvent<SignInResult>) => {
        if (event.data === "failed") reject(new Error("sign-in failed"));
      },
      { signal: done.signal },
    );
    if (!popup) return;
    // Seen closed twice: the callback closes the popup right after its message, which may still be on
    // its way. A popup cut off from its opener also reads as closed; its message still arrives here.
    let gone = false;
    poll = setInterval(() => {
      if (gone) resolve();
      gone = popup.closed;
    }, 500);
  }).finally(() => {
    done.abort();
    clearInterval(poll);
    listeners.delete(check);
  });
}

/**
 * Discord sign-in in a popup (ADR-0005). The popup is opened synchronously inside the click so
 * blockers allow it; if it is blocked anyway, the whole page goes to Discord instead and comes back
 * to where it was. Resolves when the attempt is over, signed in or not (useSession says which), and
 * rejects when it failed. Aborting `signal` cancels it.
 */
export async function signIn(signal: AbortSignal): Promise<void> {
  const width = 500;
  const height = 700;
  const left = Math.round(window.screenX + (window.outerWidth - width) / 2);
  const top = Math.round(window.screenY + (window.outerHeight - height) / 2);
  const popup = window.open("", "narze-sign-in", `popup,width=${width},height=${height},left=${left},top=${top}`);
  fromRoot = window.location.pathname === "/";
  signal.addEventListener("abort", () => {
    fromRoot = false;
    popup?.close();
  });
  try {
    const supabase = await getSupabase();
    // Supabase Auth always adds `email` to these scopes, so the sign-in page names the email too.
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: "discord",
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
        scopes: "identify guilds",
        skipBrowserRedirect: true,
      },
    });
    if (signal.aborted) return;
    if (error || !data.url) throw error ?? new Error("no sign-in URL");
    if (popup) {
      popup.location.href = data.url;
    } else {
      rememberPage();
      window.location.assign(data.url);
    }
    await ended(popup, signal);
    if (view.status === "signed-in" || !hasStoredSession()) return;
    // The popup went away after Discord said yes. Cancelled: keep nothing of it. Otherwise its message
    // was lost (a phone may freeze this tab behind the popup), so take the session it stored.
    if (signal.aborted) await supabase.auth.signOut({ scope: "local" });
    else await refresh();
  } catch (error) {
    // A cancelled one said so already, and another may have started since.
    if (!signal.aborted) fromRoot = false;
    popup?.close();
    throw error;
  }
}

/** Leaves no session in this browser, even when Supabase Auth cannot be told; throws if one is still stored. */
export async function signOut(): Promise<void> {
  const supabase = await getSupabase();
  const { error } = await supabase.auth.signOut();
  if (error) {
    // Supabase kept the session. This scope removes it before it asks the server, which may fail again.
    await supabase.auth.signOut({ scope: "local" });
    if (hasStoredSession()) throw error;
  }
  publish(SIGNED_OUT);
}
