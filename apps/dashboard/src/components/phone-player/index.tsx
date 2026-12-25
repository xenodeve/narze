"use client";

import { ArrowDown01Icon, DashboardSquare01Icon, PlusSignIcon, RemoteControlIcon } from "@hugeicons/core-free-icons";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import {
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { IconButton } from "@/components/icon";
import { VoiceLine, voiceOf } from "@/components/now-playing/voice-line";
import { inPlace } from "@/components/part";
import { Mini } from "@/components/playing-bar/mini";
import { SkeletonRows } from "@/components/skeleton";
import { type PhoneMode, setPhoneMode, usePhoneMode } from "@/lib/phone-mode";
import { dropPlayerEntry, hasPlayerEntry, pushPlayerEntry } from "@/lib/player-history";
import { axisOf } from "@/lib/swipe";
import { useFade } from "@/lib/use-fade";
import { useFocusHandover } from "@/lib/use-focus-handover";
import type { PlayerView } from "@/lib/use-player";
import { usePresence } from "@/lib/use-presence";
import { useVoiceSheetOpen } from "@/lib/voice";
import { faceOf, loadFace } from "./faces";
import { ModePicker } from "./mode-picker";
import styles from "./phone-player.module.css";
import { GLIDE_MS, leave, letGo, msFor, place, rest, type Trip, tripOf, type Way, yOf } from "./slide";

const QueueWaiting = () => (
  <div className={styles.queueBody}>
    <div className={styles.list} role="status" aria-busy="true" aria-label="กำลังโหลดคิว">
      <SkeletonRows rows={4} />
    </div>
  </div>
);

// Loaded when the Queue is first pulled up: most looks at the song never do (#140).
const QueueBody = inPlace(
  dynamic(() => import("./queue-body").then((m) => m.QueueBody), { ssr: false, loading: QueueWaiting }),
);

type Ready = Extract<PlayerView, { status: "ready" }>;

/** After a slide its parts are at rest: a little more, so it always ends. */
const REST_MS = 40;

interface PhonePlayerProps {
  guildId: string;
  /** Null while another server's is on its way: what is open stays open, with nothing in it yet. */
  player: Ready | null;
  songPage: boolean;
  /** The music began while the page was looked at: the player, or the bar, rises when it first comes. */
  started: boolean;
  /** The music ended: it goes, and is out of the way from now on. */
  leaving: boolean;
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
export function PhonePlayer({
  guildId,
  player,
  songPage,
  started,
  leaving,
  server,
  onCover,
  setAdding,
}: PhonePlayerProps) {
  const add = useCallback(() => setAdding(true), [setAdding]);
  const state = player?.state;
  const track = state?.current;
  const song = player && state && track ? { guildId, player, state, track, onAdd: add } : null;
  const next = state?.queue[0];
  const pathname = usePathname();
  const [open, setOpen] = useState(() => songPage || hasPlayerEntry());
  /** The Queue is pulled up over the player. */
  const [up, setUp] = useState(false);
  const mode = usePhoneMode();
  const Face = faceOf(mode);
  /** The others have the Queue on screen already, or behind a button of their own. */
  const pulls = mode === "sheet" || mode === "remote";
  const [picking, setPicking] = useState(false);
  /** The mode pressed, until its code is here. */
  const [asked, setAsked] = useState<PhoneMode | null>(null);
  /** The server whose player a mode was picked in: its controls rise, and not again when it is unfolded. */
  const [picked, setPicked] = useState<string | null>(null);
  if (!open && (up || picking || picked)) {
    setUp(false);
    setPicking(false);
    setPicked(null);
  }
  /** Which of the two sheets a finger moves now. */
  const [dragging, setDragging] = useState<"player" | "queue" | null>(null);
  /** Both the player and the bar are on screen: during a drag, and until the slide after it ends. */
  const [both, setBoth] = useState(started && open);
  const rises = useRef(started && open);
  const [was, setWas] = useState({ open, leaving });
  if (was.open !== open || was.leaving !== leaving) {
    setWas({ open, leaving });
    // Folded, only the bar is there to leave.
    if (open || was.open) setBoth(true);
  }
  const root = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLElement>(null);
  const queue = useRef<HTMLElement>(null);
  /** The player's slide: whether one is on, where a finger has it (0 open, 1 folded), how long it takes, and its picture's way. */
  const slide = useRef<{ on: boolean; k: number; ms: number; trip: Trip | null }>({
    on: false,
    k: 0,
    ms: GLIDE_MS,
    trip: null,
  });
  const parts = () => {
    const find = (what: string) => root.current?.querySelector<HTMLElement>(what);
    const picture = (where: string) => find(`${where} :is(img, [data-testid="cover-plain"])`)?.parentElement;
    return {
      sheet: sheet.current,
      bar: find("[data-mini]"),
      head: find("[data-player-head]"),
      // The first picture of these is the song's. The timeline has scrolled, and search first has it on top already.
      cover: mode === "timeline" || mode === "search" ? null : picture("[data-face-box]"),
      small: picture("[data-mini]"),
    };
  };
  /** How far down the player goes: what is left of the screen above the bar and the bottom menu. */
  const travel = () =>
    root.current ? Number.parseFloat(getComputedStyle(root.current).getPropertyValue("--travel")) : 0;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `parts` and `travel` only read the page
  useLayoutEffect(() => {
    const now = slide.current;
    if (leaving) {
      // The next song may come before it is gone, and it goes back up from there.
      now.on = true;
      return leave(parts());
    }
    if (!both) {
      Object.assign(now, { on: false, ms: GLIDE_MS, trip: null });
      return rest(parts());
    }
    now.trip ??= tripOf(parts());
    // One of the two is on screen since this moment: it joins the other where that is.
    if (dragging === "player") return place(parts(), now.k, travel(), now.trip);
    if (!now.on) {
      const { bar } = parts();
      place(parts(), open ? 1 : 0, travel(), now.trip);
      // There was no bar yet to rise from.
      if (rises.current && bar) bar.style.opacity = "0";
      rises.current = false;
      if (sheet.current) yOf(sheet.current);
    }
    now.on = true;
    place(parts(), open ? 0 : 1, travel(), now.trip, now.ms);
    const timer = setTimeout(() => setBoth(false), now.ms + REST_MS);
    return () => clearTimeout(timer);
  }, [both, dragging, open, leaving]);

  // Back, Forward and a new page say what is open. After Next's own update of the history entry.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `pathname` exists only to run this again
  useEffect(() => {
    const follow = () => setOpen(songPage || hasPlayerEntry());
    follow();
    window.addEventListener("popstate", follow);
    return () => window.removeEventListener("popstate", follow);
  }, [songPage, pathname]);

  const change = useCallback(
    (next: boolean, ms = GLIDE_MS) => {
      slide.current.ms = ms;
      setOpen(next);
      if (next) {
        if (!songPage) pushPlayerEntry();
      }
      // Home is what lies under it already (guild-view): only the address changes, and nothing is loaded again (#207).
      else if (songPage) window.history.pushState(null, "", "/");
      else dropPlayerEntry();
    },
    [songPage],
  );
  const turn = useCallback((next: boolean, ms = GLIDE_MS) => {
    queue.current?.style.setProperty("--ms", `${ms}ms`);
    queue.current?.style.removeProperty("transform");
    setUp(next);
  }, []);

  useLayoutEffect(() => {
    onCover(open && !leaving);
    return () => onCover(false);
  }, [open, leaving, onCover]);

  const waiting = state?.queue.length ?? 0;
  const canControl = player?.permission.canControl ?? false;
  const voice = player && voiceOf(player.state, player.voice);
  /** Another server's song comes to an empty screen. */
  const face = useFade<HTMLDivElement>(song ? guildId : null);

  /** The mode on its way: the player changes once its code is here, and to the last one asked for. */
  const wanted = useRef<PhoneMode>(undefined);
  const [failed, setFailed] = useState(false);
  const pick = async (next: PhoneMode) => {
    wanted.current = next;
    setAsked(next);
    setFailed(false);
    try {
      await loadFace(next);
    } catch {
      if (wanted.current !== next) return;
      // The picker says so, whichever button asked.
      setAsked(null);
      setFailed(true);
      setPicking(true);
      return;
    }
    if (wanted.current !== next) return;
    setPhoneMode(next);
    setAsked(null);
    setPicked(guildId);
    setPicking(false);
    // What was asked for is under it.
    turn(false);
  };
  const closePicker = () => {
    wanted.current = undefined;
    setAsked(null);
    setPicking(false);
  };

  // Focus goes where the user is now.
  const pull = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  useFocusHandover(root);
  // It came over the page that had the focus.
  useEffect(() => {
    if (document.activeElement === document.body) sheet.current?.focus({ preventScroll: true });
  }, []);
  // Pulled up or down, what had focus is out of reach: the button that takes it back gets it.
  const wasUp = useRef(up);
  useEffect(() => {
    if (wasUp.current === up) return;
    wasUp.current = up;
    // Folded away with the player: the bar's, below. The top row stays in reach: a mode was picked there.
    if (!open || document.activeElement?.closest("[data-player-head] :not([inert])")) return;
    const own = opener.current;
    const shown = own && getComputedStyle(own).display !== "none";
    (!up && shown ? own : pull.current)?.focus({ preventScroll: true });
  }, [up, open]);
  const focused = useRef(open);
  useEffect(() => {
    if (focused.current === open) return;
    focused.current = open;
    // With the music gone nobody folded it: a song may still be picked (#189).
    if (!open && !leaving) setAdding(false);
    const target = open ? sheet.current : root.current?.querySelector<HTMLElement>("[data-unfold]");
    target?.focus({ preventScroll: true });
  }, [open, leaving, setAdding]);

  // Escape puts the Queue away, then folds the player, once nothing that opened over them is left to close.
  const voiceOpen = useVoiceSheetOpen();
  useEffect(() => {
    if (!open || voiceOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector("dialog[open]")) return;
      if (up) turn(false);
      else change(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, up, voiceOpen, change, turn]);

  // Only while it can be seen: the edge alone needs neither its code nor its rows, which are not drawn in the
  // frame that starts to move it.
  const body = usePresence(up || dragging === "queue" ? true : null, GLIDE_MS + REST_MS).value;
  const rows = useDeferredValue(body);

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
    const { pointerId, clientX, clientY } = e;
    const inHead = (e.target as Element).closest("[data-player-head]") !== null;
    // Reduced motion: the swipe still folds and unfolds, but nothing slides along.
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let axis: ReturnType<typeof axisOf> = null;
    const way: Way = [[e.timeStamp, 0]];
    let sheetOf: "player" | "queue" | null = null;
    /** Where that sheet was when the finger took it, and how far it can go. */
    let from = 0;
    let far = 0;
    const at = (y: number) => Math.min(far, Math.max(0, from + y));
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const y = ev.clientY - clientY;
      way.push([ev.timeStamp, y]);
      if (!axis) {
        axis = axisOf(ev.clientX - clientX, y);
        if (axis === "x") stop.abort();
        if (axis !== "y") return;
        swiped.current = true;
        const queued = open && (y < 0 || (up && !inHead));
        sheetOf = queued ? (pulls ? "queue" : null) : "player";
        far = travel();
        if (!still && sheetOf) {
          const held = (sheetOf === "queue" ? queue : sheet).current;
          from = held ? yOf(held) : far;
          setDragging(sheetOf);
          if (sheetOf === "player") {
            slide.current.on = true;
            setBoth(true);
          }
        }
      }
      if (still || !sheetOf) return;
      if (sheetOf === "queue")
        queue.current?.style.setProperty("transform", `translateY(min(${at(y)}px, var(--down)))`);
      else {
        slide.current.k = at(y) / far;
        place(parts(), slide.current.k, far, slide.current.trip);
      }
    };
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      stop.abort();
      if (axis !== "y") return;
      setTimeout(() => {
        swiped.current = false;
      });
      setDragging(null);
      if (!sheetOf) return;
      const { to, speed } = ev.type === "pointerup" ? letGo(way, ev.timeStamp) : { to: 0, speed: 0 };
      const shown = sheetOf === "queue" ? up : open;
      const next = to === 0 ? shown : to < 0;
      // The Queue goes as far as the player, within a few px.
      const ms = msFor(Math.abs(at(way.at(-1)?.[1] ?? 0) - (next ? 0 : far)), far, speed);
      if (sheetOf === "queue") return turn(next, ms);
      slide.current.ms = ms;
      if (next !== open) change(next, ms);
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
        data-drag={dragging || undefined}
        data-sliding={both || undefined}
        data-player-over={(!leaving && (open || dragging)) || undefined}
        data-leaving={leaving || undefined}
        inert={leaving}
        onPointerDown={startSwipe}
        onDragStart={(e) => e.preventDefault()}
        onClickCapture={(e) => {
          if (!swiped.current) return;
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        {song && (!open || both) ? (
          <Mini
            key={guildId}
            guildId={guildId}
            state={song.state}
            track={song.track}
            permission={song.player.permission}
            // One that comes back under the player is not new.
            fresh={started && !both}
            leaving={leaving}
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
            data-playing-bar={!leaving || undefined}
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
                  onClick={() => turn(true)}
                  inert={up}
                >
                  คิว <span className="num">{waiting}</span>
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
            {voice ? (
              <div className={styles.inset}>
                <VoiceLine voice={voice} />
              </div>
            ) : null}
            <div
              ref={face}
              className={styles.face}
              data-face-box
              data-peek={pulls || undefined}
              data-picked={picked === guildId || undefined}
              inert={up}
            >
              {Face && song ? <Face key={`${guildId} ${mode}`} {...song} /> : null}
            </div>
            {pulls ? (
              <section
                ref={queue}
                className={styles.queue}
                data-up={up}
                data-moves={body || undefined}
                aria-label="คิวเพลง"
                data-testid="phone-queue"
              >
                <div className={styles.edge}>
                  <button
                    ref={pull}
                    type="button"
                    className={styles.pull}
                    onClick={() => turn(!up)}
                    aria-label={up ? "ย่อคิวลง" : undefined}
                  >
                    {song ? (
                      <span className={styles.words}>
                        <span className="sr-only">เปิดคิว </span>
                        <span className="tx">
                          <b>{next ? `ถัดไป ${next.title}` : canControl ? "เพลงต่อไปเอาอะไรดี" : "ยังไม่มีเพลงต่อไป"}</b>
                        </span>
                        <small className="num">{waiting} ในคิว</small>
                      </span>
                    ) : null}
                  </button>
                  {canControl ? (
                    <IconButton
                      icon={PlusSignIcon}
                      line
                      label="เพิ่มเพลง"
                      aria-haspopup="dialog"
                      inert={up}
                      onClick={add}
                    />
                  ) : null}
                </div>
                {!body ? null : rows && song ? <QueueBody key={guildId} {...song} up={up} /> : <QueueWaiting />}
              </section>
            ) : null}
          </section>
        ) : null}
      </div>
      <ModePicker
        open={picking}
        mode={mode}
        asked={asked}
        failed={failed}
        onPick={(next) => void pick(next)}
        onClose={closePicker}
      />
    </>
  );
}
