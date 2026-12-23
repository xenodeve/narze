"use client";

import { ArrowDown01Icon, DashboardSquare01Icon, PlusSignIcon, RemoteControlIcon } from "@hugeicons/core-free-icons";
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
import { QuickAdd } from "@/components/now-playing/quick-add";
import { PlayingBar } from "@/components/playing-bar";
import { SkeletonRows } from "@/components/skeleton";
import { type PhoneMode, setPhoneMode, usePhoneMode } from "@/lib/phone-mode";
import { dropPlayerEntry, hasPlayerEntry, pushPlayerEntry } from "@/lib/player-history";
import { axisOf } from "@/lib/swipe";
import { useFocusHandover } from "@/lib/use-focus-handover";
import type { PlayerView } from "@/lib/use-player";
import { usePresence } from "@/lib/use-presence";
import { useVoiceSheetOpen } from "@/lib/voice";
import { BottomSheet } from "./bottom-sheet";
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
  onCover: (covered: boolean) => void;
  /** Opens or closes AddSheet, which the app shell holds. */
  setAdding: (adding: boolean) => void;
}

/**
 * A phone's player (#188, DESIGN.md §4): it fills the screen under the top bar, and folds into the
 * playing bar. A swipe does it, following the finger, and so do the fold button and a press on the
 * bar. Open on the server's own page, whose fold leads to Home; over any other page it is one step
 * back in the browser's history. The Queue is a second sheet inside it (#189): its edge shows under the
 * song, and pulled up it covers the player. What fills it is the mode chosen in its top row (#198,
 * ./faces); folding, the history, Escape and the swipes are the same in all of them.
 */
export function PhonePlayer({ guildId, player, state, track, songPage, onCover, setAdding }: PhonePlayerProps) {
  const { permission } = player;
  const next = state.queue[0];
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(() => songPage || hasPlayerEntry());
  /** The Queue is pulled up over the player. */
  const [up, setUp] = useState(false);
  const mode = usePhoneMode();
  const Face = faceOf(mode);
  /** These two have the Queue on screen already: no second sheet to pull up. */
  const pulls = mode !== "split" && mode !== "timeline";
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
  /** Which of the two buttons asked, by its name in the DOM: a new mode has its own. */
  const asked = useRef<"remote" | "modes">("modes");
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

  // Focus goes where the user is now, unless they are in the top bar, which stays in use.
  const root = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLElement>(null);
  const pull = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  useFocusHandover(root);
  // Pulled up or down, what had focus is out of reach: the button that takes it back gets it.
  const wasUp = useRef(up);
  useEffect(() => {
    if (wasUp.current === up) return;
    wasUp.current = up;
    // Folded away with the player: the bar's, below.
    if (!open || document.activeElement?.closest("header")) return;
    const own = opener.current;
    const shown = own && getComputedStyle(own).display !== "none";
    (!up && shown ? own : pull.current)?.focus({ preventScroll: true });
  }, [up, open]);
  // Another mode has other buttons: the one that asked for it left with the old ones. After the picker has
  // closed, which gives the focus back to a button that is gone.
  const faced = useRef(mode);
  useEffect(() => {
    if (picking || faced.current === mode) return;
    faced.current = mode;
    const key = sheet.current?.querySelector<HTMLElement>(`[data-mode-key="${asked.current}"]`);
    (key ?? sheet.current)?.focus({ preventScroll: true });
  }, [picking, mode]);
  const focused = useRef(open);
  useEffect(() => {
    if (focused.current === open) return;
    focused.current = open;
    if (!open) setAdding(false);
    if (document.activeElement?.closest("header")) return;
    const target = open ? sheet.current : root.current?.querySelector<HTMLElement>("[data-unfold]");
    target?.focus({ preventScroll: true });
  }, [open, setAdding]);

  // Escape puts the Queue away, then folds the player, once nothing that opened over them is left to close.
  const voiceOpen = useVoiceSheetOpen();
  useEffect(() => {
    if (!open || voiceOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector("dialog[open]")) return;
      // The top bar's own: it stops a Voice Command.
      if ((e.target as Element).closest("header")) return;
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
        sheetOf = up || (open && y < 0) ? (pulls ? "queue" : null) : "player";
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
      el.style.removeProperty("--q");
      el.style.removeProperty("--y");
      el.style.removeProperty("--show");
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
            data-face={mode}
            tabIndex={-1}
            inert={!open}
            aria-label="เครื่องเล่น"
            // What is docked stays as it was for the page underneath (tokens.css).
            data-playing-bar
            data-testid="phone-player"
          >
            <div className={styles.face} inert={up}>
              {Face ? (
                <Face
                  key={mode}
                  guildId={guildId}
                  player={player}
                  state={state}
                  track={track}
                  covered={up && dragging !== "queue"}
                  before={
                    <button
                      type="button"
                      className={styles.fold}
                      onClick={() => change(false)}
                      aria-label="ย่อเพลงลง"
                      title="ย่อเพลงลง"
                    >
                      <HugeiconsIcon icon={ArrowDown01Icon} size={24} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  }
                  after={
                    <>
                      {pulls ? (
                        <button ref={opener} type="button" className={styles.openQueue} onClick={() => setUp(true)}>
                          คิว <span className="num">{state.queue.length}</span>
                        </button>
                      ) : null}
                      <span className={styles.modeKeys}>
                        <button
                          type="button"
                          className={styles.modeKey}
                          data-mode-key="remote"
                          aria-pressed={mode === "remote"}
                          aria-label="โหมดรีโมต"
                          title="โหมดรีโมต"
                          onClick={() => {
                            asked.current = "remote";
                            void pick(mode === "remote" ? "sheet" : "remote");
                          }}
                        >
                          <HugeiconsIcon icon={RemoteControlIcon} size={20} strokeWidth={1.75} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className={styles.modeKey}
                          data-mode-key="modes"
                          aria-haspopup="dialog"
                          aria-label="เลือกโหมด"
                          title="เลือกโหมด"
                          onClick={() => {
                            asked.current = "modes";
                            setFailed(false);
                            setPicking(true);
                          }}
                        >
                          <HugeiconsIcon icon={DashboardSquare01Icon} size={20} strokeWidth={1.75} aria-hidden="true" />
                        </button>
                      </span>
                    </>
                  }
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
                        <span className={styles.next}>
                          {next ? `ถัดไป ${next.title}` : permission.canControl ? "เพลงต่อไปเอาอะไรดี" : "ยังไม่มีเพลงต่อไป"}
                        </span>
                        {next ? <span className={`num ${styles.count}`}>{state.queue.length} ในคิว</span> : null}
                      </>
                    )}
                  </button>
                  {!up && permission.canControl ? (
                    <button
                      type="button"
                      className={styles.plus}
                      onClick={() => setAdding(true)}
                      aria-haspopup="dialog"
                      aria-label="เพิ่มเพลง"
                      title="เพิ่มเพลง"
                    >
                      <HugeiconsIcon icon={PlusSignIcon} size={20} strokeWidth={1.75} aria-hidden="true" />
                    </button>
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
          document.querySelector<HTMLElement>("[data-unfold]") ?? document.querySelector<HTMLElement>("main");
        left?.focus({ preventScroll: true });
      });
    },
    [],
  );
  return (
    <BottomSheet open={open} title="เพิ่มเพลง" tall onClose={onClose}>
      <QuickAdd guildId={guildId} />
    </BottomSheet>
  );
}
