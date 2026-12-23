"use client";

import { ArrowDown01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { PlayerState, Track } from "@narze/shared";
import dynamic from "next/dynamic";
import { usePathname, useRouter } from "next/navigation";
import {
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Stage } from "@/components/now-playing/stage";
import { PlayingBar } from "@/components/playing-bar";
import { SkeletonRows } from "@/components/skeleton";
import { dropPlayerEntry, hasPlayerEntry, pushPlayerEntry } from "@/lib/player-history";
import { axisOf } from "@/lib/swipe";
import type { PlayerView } from "@/lib/use-player";
import { usePresence } from "@/lib/use-presence";
import { useVoiceSheetOpen } from "@/lib/voice";
import styles from "./phone-player.module.css";

const SidePanel = dynamic(() => import("@/components/now-playing/side-panel").then((m) => m.SidePanel), {
  ssr: false,
  loading: () => <SkeletonRows rows={3} />,
});

type Ready = Extract<PlayerView, { status: "ready" }>;

/** The slide in phone-player.module.css (--t-glide), and a little more so it always ends. */
const SLIDE_MS = 460;
/** A slow drag folds or unfolds past this far; a quick one (px per ms) sooner. */
const FAR = 90;
const FLICK = 24;
const FAST = 0.5;

/** The Queue over the player, with quick search beside it. A native <dialog>: focus and Escape come with it. */
function QueueDialog({
  guildId,
  player,
  open,
  onClose,
}: {
  guildId: string;
  player: Ready;
  open: boolean;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    // showModal() would throw on an open one.
    if (!open) dialog.current?.close();
    else if (!dialog.current?.open) dialog.current?.showModal();
  }, [open]);
  return (
    <dialog
      ref={dialog}
      className={styles.queue}
      aria-label="คิวเพลง"
      // React also hands this one the `close` of a dialog inside it (the clear-Queue question).
      onClose={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      data-testid="phone-queue"
    >
      <button type="button" className={styles.close} onClick={onClose}>
        ปิด
      </button>
      <SidePanel guildId={guildId} player={player} queueOnly={false} />
    </dialog>
  );
}

interface PhonePlayerProps {
  guildId: string;
  player: Ready;
  state: PlayerState;
  track: Track;
  songPage: boolean;
  onCover: (covered: boolean) => void;
}

/**
 * A phone's player (#188, DESIGN.md §4): it fills the screen under the top bar, and folds into the
 * playing bar. A swipe does it, following the finger, and so do the fold button and a press on the
 * bar. Open on the server's own page, whose fold leads to Home; over any other page it is one step
 * back in the browser's history.
 */
export function PhonePlayer({ guildId, player, state, track, songPage, onCover }: PhonePlayerProps) {
  const { permission, voice } = player;
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(() => songPage || hasPlayerEntry());
  const [dragging, setDragging] = useState(false);
  /** Both the player and the bar are on screen: during a drag, and until the slide after it ends. */
  const [both, setBoth] = useState(false);
  const [was, setWas] = useState(open);
  if (was !== open) {
    setWas(open);
    setBoth(true);
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: a change of `open` starts the slide's time again
  useEffect(() => {
    if (!both || dragging) return;
    const timer = setTimeout(() => setBoth(false), SLIDE_MS);
    return () => clearTimeout(timer);
  }, [both, dragging, open]);

  // Back, Forward and a new page say what is open. After Next's own update of the history entry.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `pathname` exists only to run this again
  useEffect(() => {
    const follow = () => setOpen(songPage || hasPlayerEntry());
    follow();
    window.addEventListener("popstate", follow);
    return () => window.removeEventListener("popstate", follow);
  }, [songPage, pathname]);

  const change = useCallback(
    (next: boolean) => {
      setOpen(next);
      if (next) {
        if (!songPage) pushPlayerEntry();
      } else if (songPage) router.push("/");
      else dropPlayerEntry();
    },
    [songPage, router],
  );
  useEffect(() => {
    if (songPage) router.prefetch("/");
  }, [songPage, router]);

  useLayoutEffect(() => {
    onCover(open);
    return () => onCover(false);
  }, [open, onCover]);

  // Focus goes where the user is now, unless they are in the top bar, which stays in use.
  const root = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLElement>(null);
  const focused = useRef(open);
  useEffect(() => {
    if (focused.current === open) return;
    focused.current = open;
    if (document.activeElement?.closest("header")) return;
    const target = open ? sheet.current : root.current?.querySelector<HTMLElement>("[data-unfold]");
    target?.focus({ preventScroll: true });
  }, [open]);

  // Escape folds it, once nothing that opened over it is left to close.
  const voiceOpen = useVoiceSheetOpen();
  useEffect(() => {
    if (!open || voiceOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector("dialog[open]")) return;
      // The top bar's own: it stops a Voice Command.
      if ((e.target as Element).closest("header")) return;
      change(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, voiceOpen, change]);

  const [queueOpen, setQueueOpen] = useState(false);
  const queue = usePresence(queueOpen ? true : null);
  const closeQueue = useCallback(() => setQueueOpen(false), []);

  /** Set while a drag ends, so the press it began with does nothing. */
  const swiped = useRef(false);
  const gesture = useRef<AbortController>(undefined);
  useEffect(() => () => gesture.current?.abort(), []);

  const startSwipe = (e: ReactPointerEvent<HTMLDivElement>) => {
    const el = root.current;
    // The seek bar and the volume are dragged themselves.
    if (!el || !e.isPrimary || e.button !== 0 || (e.target as Element).closest("input, label")) return;
    gesture.current?.abort();
    const stop = new AbortController();
    gesture.current = stop;
    const { pointerId, clientX, clientY, timeStamp } = e;
    // Reduced motion: the swipe still folds and unfolds, but nothing slides along.
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let axis: ReturnType<typeof axisOf> = null;
    let y = 0;
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      y = ev.clientY - clientY;
      if (!axis) {
        axis = axisOf(ev.clientX - clientX, y);
        if (axis === "x") stop.abort();
        if (axis !== "y") return;
        swiped.current = true;
        if (!still) {
          setDragging(true);
          setBoth(true);
        }
      }
      if (still) return;
      el.style.setProperty("--y", `${y}px`);
      // Unfolding, the player takes the bar's place over the first bit of the way.
      if (!open) el.style.setProperty("--show", String(Math.min(1, Math.max(0, -y / 80))));
    };
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      stop.abort();
      if (axis !== "y") return;
      setTimeout(() => {
        swiped.current = false;
      });
      el.style.removeProperty("--y");
      el.style.removeProperty("--show");
      setDragging(false);
      const far = open ? y : -y;
      const quick = far > FLICK && far / (ev.timeStamp - timeStamp) > FAST;
      if (ev.type === "pointerup" && (far > FAR || quick)) change(!open);
    };
    window.addEventListener("pointermove", move, { signal: stop.signal });
    window.addEventListener("pointerup", end, { signal: stop.signal });
    window.addEventListener("pointercancel", end, { signal: stop.signal });
  };

  return (
    <>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: swipes only; every swipe has a button that does the same */}
      <div
        ref={root}
        className={styles.root}
        data-open={open}
        data-slide={both || undefined}
        data-drag={dragging || undefined}
        data-player-over={open || dragging || undefined}
        onPointerDown={startSwipe}
        onDragStart={(e) => e.preventDefault()}
        onClickCapture={(e) => {
          if (!swiped.current) return;
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        {!open || both ? (
          <PlayingBar
            guildId={guildId}
            state={state}
            track={track}
            permission={permission}
            covered={open}
            onUnfold={() => change(true)}
          />
        ) : null}
        {open || both ? (
          <section
            ref={sheet}
            className={styles.sheet}
            tabIndex={-1}
            inert={!open}
            aria-label="เครื่องเล่น"
            // What is docked stays as it was for the page underneath (tokens.css).
            data-playing-bar
            data-testid="phone-player"
          >
            <Stage
              phone
              guildId={guildId}
              state={state}
              permission={permission}
              voice={voice}
              before={() => (
                <button
                  type="button"
                  className={styles.fold}
                  onClick={() => change(false)}
                  aria-label="ย่อเพลงลง"
                  title="ย่อเพลงลง"
                >
                  <HugeiconsIcon icon={ArrowDown01Icon} size={24} strokeWidth={1.75} aria-hidden="true" />
                </button>
              )}
              after={
                <button
                  type="button"
                  className={styles.openQueue}
                  aria-haspopup="dialog"
                  onClick={() => setQueueOpen(true)}
                >
                  คิว <span className="num">{state.queue.length}</span>
                </button>
              }
            />
          </section>
        ) : null}
      </div>
      {queue.value ? <QueueDialog guildId={guildId} player={player} open={queue.open} onClose={closeQueue} /> : null}
    </>
  );
}
