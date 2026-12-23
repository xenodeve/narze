"use client";

import { ArrowDown01Icon, DashboardSquare01Icon, PlusSignIcon, RemoteControlIcon } from "@hugeicons/core-free-icons";
import type { PlayerState, Track } from "@narze/shared";
import dynamic from "next/dynamic";
import { usePathname, useRouter } from "next/navigation";
import {
  type CSSProperties,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { AddedToast } from "@/components/app-shell/added-toast";
import { IconButton } from "@/components/icon";
import { QuickAdd } from "@/components/now-playing/quick-add";
import { VoiceLine } from "@/components/now-playing/voice-line";
import { Often } from "@/components/often";
import { Mini } from "@/components/playing-bar";
import { Sheet } from "@/components/sheet";
import { SkeletonRows } from "@/components/skeleton";
import { type PhoneMode, setPhoneMode, usePhoneMode } from "@/lib/phone-mode";
import { dropPlayerEntry, hasPlayerEntry, pushPlayerEntry } from "@/lib/player-history";
import { axisOf } from "@/lib/swipe";
import { useFocusHandover } from "@/lib/use-focus-handover";
import type { PlayerView } from "@/lib/use-player";
import { usePresence } from "@/lib/use-presence";
import { useVoiceSheetOpen } from "@/lib/voice";
import { faceOf, loadFace } from "./faces";
import { ModePicker } from "./mode-picker";
import styles from "./phone-player.module.css";

// Loaded when the Queue is first pulled up: most looks at the song never do (#140).
const QueueBody = dynamic(() => import("./queue-body").then((m) => m.QueueBody), {
  ssr: false,
  loading: () => (
    <div className={styles.queueBody}>
      <div className={styles.list} role="status" aria-busy="true" aria-label="กำลังโหลดคิว">
        <SkeletonRows rows={4} />
      </div>
    </div>
  ),
});

type Ready = Extract<PlayerView, { status: "ready" }>;

/** The slide in phone-player.module.css (--t-glide), and a little more so it always ends. */
const SLIDE_MS = 460;
/** What is left of the player when it is folded: the bar and the bottom menu (the same in phone-player.module.css). */
const DOCK = 125;
/** A slow drag folds or unfolds past this far; a quick one (px per ms) sooner. */
const FAR = 90;
const FLICK = 24;
const FAST = 0.5;

interface PhonePlayerProps {
  guildId: string;
  player: Ready;
  state: PlayerState;
  track: Track;
  songPage: boolean;
  /** Its server's name, for the top row. */
  server: ReactNode;
  onCover: (covered: boolean) => void;
  /** Opens or closes AddSheet, which the app shell holds. */
  setAdding: (adding: boolean) => void;
}

/**
 * A phone's player (#188, DESIGN.md §4): it fills the screen, with a top row of its own, and folds into the
 * playing bar. A swipe does it, following the finger, and so do the fold button and a press on the
 * bar. Open on the server's own page, whose fold leads to Home; over any other page it is one step
 * back in the browser's history. The Queue is a second sheet inside it (#189): its edge shows under the
 * song, and pulled up it covers all but the top row. What fills the player is the mode chosen in that row
 * (#198, ./faces); folding, the history, Escape and the swipes are the same in all of them.
 */
export function PhonePlayer({ guildId, player, state, track, songPage, server, onCover, setAdding }: PhonePlayerProps) {
  const { permission } = player;
  const next = state.queue[0];
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(() => songPage || hasPlayerEntry());
  /** The Queue is pulled up over the player. */
  const [up, setUp] = useState(false);
  const mode = usePhoneMode();
  const Face = faceOf(mode);
  /** The others have the Queue on screen already, or behind a button of their own. */
  const pulls = mode === "sheet" || mode === "remote";
  const [picking, setPicking] = useState(false);
  if (!open && (up || picking)) {
    setUp(false);
    setPicking(false);
  }
  /** Which of the two sheets a finger moves now. */
  const [dragging, setDragging] = useState<"player" | "queue" | null>(null);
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

  /** The mode on its way: the player changes once its code is here, and to the last one asked for. */
  const wanted = useRef<PhoneMode>(undefined);
  const [failed, setFailed] = useState(false);
  const pick = async (next: PhoneMode) => {
    wanted.current = next;
    setFailed(false);
    try {
      await loadFace(next);
    } catch {
      if (wanted.current !== next) return;
      // The picker says so, whichever button asked.
      setFailed(true);
      setPicking(true);
      return;
    }
    if (wanted.current !== next) return;
    setPhoneMode(next);
    setPicking(false);
  };
  const closePicker = () => {
    wanted.current = undefined;
    setPicking(false);
  };

  // Focus goes where the user is now.
  const root = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLElement>(null);
  const pull = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  useFocusHandover(root);
  // Another server was picked in the top row: the player with that button is gone, and this one is here.
  useEffect(() => {
    if (document.activeElement === document.body) sheet.current?.focus({ preventScroll: true });
  }, []);
  // Pulled up or down, what had focus is out of reach: the button that takes it back gets it.
  const wasUp = useRef(up);
  useEffect(() => {
    if (wasUp.current === up) return;
    wasUp.current = up;
    // Folded away with the player: the bar's, below.
    if (!open) return;
    const own = opener.current;
    const shown = own && getComputedStyle(own).display !== "none";
    (!up && shown ? own : pull.current)?.focus({ preventScroll: true });
  }, [up, open]);
  const focused = useRef(open);
  useEffect(() => {
    if (focused.current === open) return;
    focused.current = open;
    if (!open) setAdding(false);
    const target = open ? sheet.current : root.current?.querySelector<HTMLElement>("[data-unfold]");
    target?.focus({ preventScroll: true });
  }, [open, setAdding]);

  // Escape puts the Queue away, then folds the player, once nothing that opened over them is left to close.
  const voiceOpen = useVoiceSheetOpen();
  useEffect(() => {
    if (!open || voiceOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector("dialog[open]")) return;
      if (up) setUp(false);
      else change(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, up, voiceOpen, change]);

  // Only while it can be seen: the edge alone needs neither its code nor its rows.
  const body = usePresence(up || dragging === "queue" ? true : null, SLIDE_MS).value;

  /** Set while a drag ends, so the press it began with does nothing. */
  const swiped = useRef(false);
  const gesture = useRef<AbortController>(undefined);
  useEffect(() => () => gesture.current?.abort(), []);

  /**
   * One finger, several things it could move. Who gets it is settled by where it starts, then by the way
   * it sets off, and never changes on the way:
   * - the seek bar and the volume: that control. A dialog: nothing here.
   * - a part that scrolls in another mode (#198): never a sheet either.
   * - the list in the Queue: never a sheet, not even at the top of its scroll. Up and down scrolls it, a
   *   row's handle reorders, sideways removes. So no reorder and no scroll can close the Queue.
   * - the top row, which is the player's own even with the Queue up: down folds the player.
   * - anywhere else with the Queue up (its edge, the song, the keys): down puts the Queue away.
   * - anywhere else on the player: up pulls the Queue up, where the mode has it to pull; down folds the player.
   * - the bar: up unfolds the player.
   */
  const startSwipe = (e: ReactPointerEvent<HTMLDivElement>) => {
    const el = root.current;
    if (!el || !e.isPrimary || e.button !== 0) return;
    if ((e.target as Element).closest("input, label, dialog, [data-queue-list], [data-own-scroll]")) return;
    gesture.current?.abort();
    const stop = new AbortController();
    gesture.current = stop;
    const { pointerId, clientX, clientY, timeStamp } = e;
    const inHead = (e.target as Element).closest("[data-player-head]") !== null;
    // Reduced motion: the swipe still folds and unfolds, but nothing slides along.
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let axis: ReturnType<typeof axisOf> = null;
    let y = 0;
    let sheetOf: "player" | "queue" | null = null;
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      y = ev.clientY - clientY;
      if (!axis) {
        axis = axisOf(ev.clientX - clientX, y);
        if (axis === "x") stop.abort();
        if (axis !== "y") return;
        swiped.current = true;
        const queued = open && (y < 0 || (up && !inHead));
        sheetOf = queued ? (pulls ? "queue" : null) : "player";
        if (!still && sheetOf) {
          setDragging(sheetOf);
          if (sheetOf === "player") setBoth(true);
        }
      }
      if (still || !sheetOf) return;
      if (sheetOf === "queue") {
        el.style.setProperty("--q", `${y}px`);
        return;
      }
      const folded = (open ? 0 : 1) + y / (window.innerHeight - DOCK);
      el.style.setProperty("--k", String(Math.min(1, Math.max(0, folded))));
    };
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      stop.abort();
      if (axis !== "y") return;
      setTimeout(() => {
        swiped.current = false;
      });
      el.style.removeProperty("--q");
      // React sets it again only when `open` changes.
      el.style.setProperty("--k", open ? "0" : "1");
      setDragging(null);
      if (!sheetOf) return;
      const shown = sheetOf === "queue" ? up : open;
      const far = shown ? y : -y;
      const quick = far > FLICK && far / (ev.timeStamp - timeStamp) > FAST;
      if (ev.type !== "pointerup" || !(far > FAR || quick)) return;
      if (sheetOf === "queue") setUp(!up);
      else change(!open);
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
        style={{ "--k": open ? 0 : 1 } as CSSProperties}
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
          <Mini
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
            data-face={mode}
            tabIndex={-1}
            inert={!open}
            aria-label="เครื่องเล่น"
            // What is docked stays as it was for the page underneath (tokens.css).
            data-playing-bar
            data-testid="phone-player"
          >
            <div className={styles.head} data-player-head>
              <IconButton icon={ArrowDown01Icon} size={24} label="ย่อเพลงลง" onClick={() => change(false)} />
              <div className={styles.server}>{server}</div>
              {pulls ? (
                <button
                  ref={opener}
                  type="button"
                  className={`btn slim ${styles.openQueue}`}
                  onClick={() => setUp(true)}
                  inert={up}
                >
                  คิว <span className="num">{state.queue.length}</span>
                </button>
              ) : null}
              <span className={styles.modes}>
                <IconButton
                  icon={RemoteControlIcon}
                  label="โหมดรีโมต"
                  title={mode === "remote" ? "ออกจากโหมดรีโมต" : "โหมดรีโมต"}
                  aria-pressed={mode === "remote"}
                  onClick={() => void pick(mode === "remote" ? "sheet" : "remote")}
                />
                <IconButton
                  icon={DashboardSquare01Icon}
                  label="เลือกโหมด"
                  aria-haspopup="dialog"
                  onClick={() => {
                    setFailed(false);
                    setPicking(true);
                  }}
                />
              </span>
            </div>
            {player.voice ? (
              <div className={styles.inset}>
                <VoiceLine voice={player.voice} />
              </div>
            ) : null}
            <div className={styles.face} data-peek={pulls || undefined} inert={up}>
              {Face ? (
                <Face
                  key={mode}
                  guildId={guildId}
                  player={player}
                  state={state}
                  track={track}
                  onAdd={() => setAdding(true)}
                />
              ) : null}
            </div>
            {pulls ? (
              <section className={styles.queue} data-up={up} aria-label="คิวเพลง" data-testid="phone-queue">
                <div className={styles.edge}>
                  <button
                    ref={pull}
                    type="button"
                    className={styles.pull}
                    onClick={() => setUp(!up)}
                    aria-label={up ? "ย่อคิวลง" : undefined}
                  >
                    {up ? null : (
                      <>
                        <span className="sr-only">เปิดคิว </span>
                        <span className="tx">
                          <b>
                            {next ? `ถัดไป ${next.title}` : permission.canControl ? "เพลงต่อไปเอาอะไรดี" : "ยังไม่มีเพลงต่อไป"}
                          </b>
                        </span>
                        <small className="num">{state.queue.length} ในคิว</small>
                      </>
                    )}
                  </button>
                  {!up && permission.canControl ? (
                    <IconButton
                      icon={PlusSignIcon}
                      line
                      label="เพิ่มเพลง"
                      aria-haspopup="dialog"
                      onClick={() => setAdding(true)}
                    />
                  ) : null}
                </div>
                {body ? (
                  <QueueBody
                    guildId={guildId}
                    player={player}
                    state={state}
                    track={track}
                    up={up}
                    onAdd={() => setAdding(true)}
                  />
                ) : null}
              </section>
            ) : null}
          </section>
        ) : null}
      </div>
      <ModePicker open={picking} mode={mode} failed={failed} onPick={(next) => void pick(next)} onClose={closePicker} />
    </>
  );
}

/** The search that adds a song, over the player (#189). It outlives the song, so the app shell holds it. */
export function AddSheet({ guildId, open, onClose }: { guildId: string; open: boolean; onClose: () => void }) {
  // The button that opened it may be gone, with the song or with the player that folded: focus goes on to what is left.
  useEffect(
    () => () => {
      setTimeout(() => {
        if (document.activeElement !== document.body) return;
        const left =
          document.querySelector<HTMLElement>('[data-testid="phone-player"]:not([inert])') ??
          document.querySelector<HTMLElement>("[data-unfold]") ??
          document.querySelector<HTMLElement>("main");
        left?.focus({ preventScroll: true });
      });
    },
    [],
  );
  const place = useId();
  return (
    <Sheet open={open} title="เพิ่มเพลง" tall onClose={onClose}>
      <QuickAdd
        guildId={guildId}
        place={place}
        top
        idle={(play) => <Often guildId={guildId} limit={6} onPlay={play} />}
      />
      <AddedToast guildId={guildId} place={place} />
    </Sheet>
  );
}
