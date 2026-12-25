"use client";

import { Cancel01Icon, DragDropVerticalIcon } from "@hugeicons/core-free-icons";
import type { PlayerAction, Track } from "@narze/shared";
import { startTimes } from "@narze/shared/progress";
import { moveTrack } from "@narze/shared/queue";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import { Cover } from "@/components/cover";
import { Icon, IconButton } from "@/components/icon";
import { inPlace, Wall } from "@/components/part";
import { SkeletonRows } from "@/components/skeleton";
import { explain, sendCommand } from "@/lib/control";
import { formatTime, thaiTime } from "@/lib/format";
import { keysOf } from "@/lib/queue-keys";
import { useTokenHex } from "@/lib/tokens";
import type { PlayerView } from "@/lib/use-player";
import styles from "./queue-panel.module.css";

/** DESIGN.md §7: `row` 360 ms in from −6px, a reorder glides 320 ms, both on `--ease`. */
const EASE = [0.23, 1, 0.32, 1] as const;
const ROW = { duration: 0.36, ease: EASE, layout: { duration: 0.32, ease: EASE } };
/** A row that leaves fades where it was, out of the list at once (`popLayout`), and the rest glide to their places. */
const GONE = { opacity: 0, transition: { duration: 0.16, ease: EASE } };
/** One that is played now goes up as it does. Where it never lands, the row comes back the same way. */
const JUMP = { opacity: 0, y: -12, scale: 0.98, transition: { duration: 0.32, ease: EASE } };
const HOME = { opacity: 1, y: 0, scale: 1 };

// Touch: swipe a row to remove it (the supplied SwipeRow); client-only, like every supplied canvas/gesture.
const SwipeRow = dynamic(() => import("@/components/vendor/swipe-row/SwipeRow"), {
  ssr: false,
  // As high as the row it stands for: without it the songs lie on each other, then glide apart under the finger.
  loading: () => <div className="row" />,
});

// A Queue with songs never loads it (#187).
const EmptyQueue = inPlace(
  dynamic(() => import("./empty-queue").then((m) => m.EmptyQueue), {
    ssr: false,
    loading: () => (
      <div role="status" aria-busy="true" aria-label="กำลังโหลดเพลงแนะนำ">
        <SkeletonRows rows={3} />
      </div>
    ),
  }),
);

/** The handle and the remove button keep their pointer: a drag that begins there is not a swipe. */
const keepFromSwipe = (e: React.PointerEvent) => e.stopPropagation();

const removeAt = (queue: Track[], index: number) => queue.filter((_, i) => i !== index);

/** An acknowledged edit whose state update never arrives (lost event) stops showing the guess. */
const GUESS_TIMEOUT_MS = 5_000;

/**
 * The upcoming queue (#102): a press on a song plays it now; remove, clear with confirm, and reorder by
 * pointer drag, keyboard (handle + arrow keys, announced) or, on touch, swipe-to-remove. Edits are
 * optimistic and the server's next state (or a refusal) replaces them.
 */
export function QueuePanel({
  guildId,
  player,
  times,
}: {
  guildId: string;
  player: Extract<PlayerView, { status: "ready" }>;
  /** When each song starts, in place of how long it is. */
  times?: boolean;
}) {
  const { state, permission, jumping } = player;
  const revision = state?.revision ?? 0;
  const [optimistic, setOptimistic] = useState<Track[] | null>(null);
  // The supplied SwipeRow picks its drawer text from a hex colour; a CSS variable always gave white,
  // which is 2.79:1 on the dark theme's red (#114). The theme's own hex lets it choose.
  const danger = useTokenHex("--danger", "#c4302b");
  const [message, setMessage] = useState<string | null>(null);
  const [announce, setAnnounce] = useState("");
  const [drag, setDrag] = useState<{ from: number; to: number; key?: string } | null>(null);
  /** How often the server refused to remove a song: its swipe had folded the row away, so it gets a new one. */
  const [refused, setRefused] = useState<Record<string, number>>({});
  const [confirming, setConfirming] = useState(false);
  const list = useRef<HTMLOListElement>(null);
  const shown = optimistic ?? state?.queue ?? [];
  const keys = useMemo(() => keysOf(shown), [shown]);
  const canEdit = permission.canControl;
  const starts = times && state ? startTimes({ ...state, queue: shown }) : [];

  // A new server state is the truth: drop the optimistic copy.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a new revision should clear it
  useEffect(() => setOptimistic(null), [revision]);

  const edit = async (command: PlayerAction, guess: Track[] | null) => {
    setMessage(null);
    if (guess) setOptimistic(guess);
    const ack = await sendCommand(guildId, command);
    if (!ack.ok) {
      setOptimistic(null);
      setMessage(explain(ack));
    } else if (guess) {
      setTimeout(() => setOptimistic((current) => (current === guess ? null : current)), GUESS_TIMEOUT_MS);
    }
    return ack.ok;
  };

  /** Every edit names its track: an index alone may point at another one by the time it lands. */
  const removeTrack = async (index: number) => {
    const key = keys[index] ?? "";
    if (await edit({ action: "remove", index, uri: shown[index]?.uri ?? "" }, removeAt(shown, index))) return;
    setRefused((all) => ({ ...all, [key]: (all[key] ?? 0) + 1 }));
  };

  /** The row whose handle takes focus once the list is drawn again: a track moved with the arrow keys. */
  const landing = useRef<string | null>(null);

  const move = (from: number, to: number, byKey = false) => {
    const next = moveTrack(shown, from, to);
    if (!next || to === from || to === from + 1) return;
    void edit({ action: "move", from, to, uri: shown[from]?.uri ?? "" }, next);
    const landed = to > from ? to : to + 1;
    setAnnounce(`ย้าย ${shown[from]?.title ?? ""} ไปลำดับที่ ${landed}`);
    // By where it landed: a track that is in the Queue twice trades keys with the other one.
    if (byKey) landing.current = keysOf(next)[landed - 1] ?? null;
  };

  /** Ends a drag in progress (also on unmount, so no listener outlives the panel). */
  const endDrag = useRef<(() => void) | null>(null);
  useEffect(() => () => endDrag.current?.(), []);

  /**
   * Pointer drag on the handle: the row goes with the pointer, and the drop index is where that sits between the
   * middles of the rows. The handle captures the pointer, so the drag follows it outside the list; a cancelled
   * pointer (a scroll gesture, a system dialog) ends the drag without moving anything.
   */
  const startDrag = (from: number) => (e: React.PointerEvent<HTMLButtonElement>) => {
    keepFromSwipe(e);
    if (!canEdit || e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget;
    const key = keys[from];
    const held = rowOf(key);
    let to = from;
    let measured: string[] | undefined;
    let middles: number[] = [];
    const onMove = (ev: PointerEvent) => {
      // Places in the list, so neither a scroll nor a row that still glides changes them; new ones for a new Queue.
      if (measured !== before.current) {
        measured = before.current;
        middles = measured.map((k) => {
          const row = rowOf(k);
          return row ? row.offsetTop + row.offsetHeight / 2 : 0;
        });
      }
      const y = ev.clientY - (list.current?.getBoundingClientRect().top ?? 0);
      held?.style.setProperty("--dy", `${ev.clientY - e.clientY}px`);
      const next = middles.filter((middle) => middle <= y).length;
      if (next === to) return;
      to = next;
      setDrag({ from, to, key });
    };
    const stop = () => {
      handle.removeEventListener("pointermove", onMove);
      handle.removeEventListener("pointerup", onUp);
      handle.removeEventListener("pointercancel", stop);
      endDrag.current = null;
      // Its `--dy` stays: motion/react still has to see where it was let go, to glide it home from there.
      setDrag(null);
    };
    const onUp = (ev: PointerEvent) => {
      onMove(ev);
      stop();
      move(from, to);
    };
    endDrag.current?.();
    endDrag.current = stop;
    handle.setPointerCapture(e.pointerId);
    handle.addEventListener("pointermove", onMove);
    handle.addEventListener("pointerup", onUp);
    handle.addEventListener("pointercancel", stop);
    held?.style.setProperty("--dy", "0px");
    setDrag({ from, to, key });
  };

  // Out of the voice channel in the middle of a drag: the handle goes, and never says that it was let go.
  useEffect(() => {
    if (!canEdit) endDrag.current?.();
  }, [canEdit]);

  const onHandleKey = (index: number) => (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowUp" && index > 0) {
      e.preventDefault();
      move(index, index - 1, true);
    } else if (e.key === "ArrowDown" && index < shown.length - 1) {
      e.preventDefault();
      move(index, index + 2, true);
    }
  };

  const rowOf = (key: string | undefined) =>
    key === undefined ? null : list.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`);
  useEffect(() => {
    if (!landing.current) return;
    rowOf(landing.current)?.querySelector<HTMLElement>('[data-act="move"]')?.focus();
    landing.current = null;
  });

  // Focus stays in the Queue when its row leaves it (removed, played, or gone in another tab): the row
  // that took the place gets it, on the same button. The old row is still in the DOM, folding away.
  const heading = useRef<HTMLHeadingElement>(null);
  const before = useRef(keys);
  const cleared = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a change of rows can take the focus away
  useEffect(() => {
    const was = before.current;
    before.current = keys;
    const held = document.activeElement as HTMLElement | null;
    const left = held?.closest<HTMLElement>("[data-row]");
    if (left && list.current?.contains(left) && !keys.includes(left.dataset.key ?? "")) {
      const at = Math.max(0, Math.min(was.indexOf(left.dataset.key ?? ""), keys.length - 1));
      const row = rowOf(keys[at]);
      const same = held?.dataset.act ? row?.querySelector<HTMLElement>(`[data-act="${held.dataset.act}"]`) : null;
      (same ?? row?.querySelector("button") ?? heading.current)?.focus();
    }
    // The button that asked to clear it left with the last row.
    if (cleared.current && keys.length === 0) heading.current?.focus();
    cleared.current = false;
    // The row that is held is gone: nothing is left to drop.
    if (drag?.key && !keys.includes(drag.key)) endDrag.current?.();
  }, [keys]);

  return (
    <section className={styles.panel} aria-labelledby="queue-title">
      <div className={styles.head} data-empty={shown.length === 0 || undefined}>
        <h2 ref={heading} id="queue-title" tabIndex={-1}>
          {shown.length > 0 ? (
            <>
              ถัดไป<span className="num"> {shown.length} เพลง</span>
            </>
          ) : !canEdit ? (
            "ยังไม่มีเพลงต่อไป"
          ) : state?.current ? (
            "เพลงต่อไปเอาอะไรดี"
          ) : (
            "เปิดเพลงแรกกัน"
          )}
        </h2>
        {canEdit && shown.length > 0 ? (
          <button type="button" className="text" onClick={() => setConfirming(true)}>
            ล้างคิว
          </button>
        ) : null}
      </div>
      <p className="sr-only" aria-live="polite">
        {announce}
      </p>
      {message ? (
        <p role="alert" className={`enter ${styles.message}`}>
          {message}
        </p>
      ) : null}
      {/* Always here, so the last row leaves like any other, with the invitation already in its place. */}
      <ol ref={list} className={styles.list} data-testid="queue">
        {/* DESIGN.md §7 (#174): a new track drops in (`row`), a removed one fades, a reorder
              glides (`layout`, 320 ms). initial={false}: rows already there do not replay on mount. */}
        <MotionConfig reducedMotion="user">
          <AnimatePresence initial={false} mode="popLayout">
            {shown.map((track, i) => {
              const key = keys[i] ?? String(i);
              const start = starts[i];
              const song = (
                <>
                  <Cover artwork={track.artworkUrl} uri={track.uri} />
                  <span className="tx">
                    <b>{track.title}</b>
                    <small>
                      {track.author ? `${track.author}, ` : ""}ขอโดย {track.requester.name}
                    </small>
                  </span>
                </>
              );
              const row = (
                <div className="row">
                  {canEdit ? (
                    <>
                      <button
                        type="button"
                        className={styles.grip}
                        data-act="move"
                        aria-label={`ย้าย ${track.title} (ลำดับที่ ${i + 1}) ใช้ลูกศรขึ้นลง`}
                        onPointerDown={startDrag(i)}
                        onKeyDown={onHandleKey(i)}
                      >
                        <Icon icon={DragDropVerticalIcon} size={18} />
                      </button>
                      <button
                        type="button"
                        className="hit"
                        data-act="play"
                        title="เล่นเพลงนี้ตอนนี้"
                        onClick={() => void edit({ action: "playNow", index: i, uri: track.uri }, null)}
                      >
                        <span className="sr-only">เล่นตอนนี้ </span>
                        {song}
                      </button>
                    </>
                  ) : (
                    <>
                      <span className={`num ${styles.pos}`}>{i + 1}</span>
                      <span className="hit">{song}</span>
                    </>
                  )}
                  <span className="len num">
                    {typeof start === "number" ? thaiTime(start) : formatTime(track.durationMs)}
                  </span>
                  {canEdit ? (
                    <IconButton
                      icon={Cancel01Icon}
                      size={18}
                      label={`ลบ ${track.title} ออกจากคิว`}
                      title="ลบออกจากคิว"
                      data-act="remove"
                      onPointerDown={keepFromSwipe}
                      onClick={() => void removeTrack(i)}
                    />
                  ) : null}
                </div>
              );
              return (
                <motion.li
                  key={key}
                  layout="position"
                  initial={{ opacity: 0, y: -6 }}
                  // Announced by `queue:jump`, before the update (spec #39).
                  animate={jumping === i ? JUMP : HOME}
                  exit={GONE}
                  transition={ROW}
                  data-row
                  data-key={key}
                  data-testid="queue-row"
                  data-dragging={drag?.key === key ? "" : undefined}
                  data-drop-before={drag && drag.to === i && drag.to !== drag.from ? "" : undefined}
                  className={styles.item}
                >
                  {canEdit ? (
                    <Wall instead={row}>
                      <SwipeRow
                        key={refused[key]}
                        direction="left"
                        height={i === shown.length - 1 ? 64 : 63}
                        radius={0}
                        rowColor="var(--row, var(--bg))"
                        drawerColor={danger}
                        actionColor={danger}
                        textColor="var(--ink)"
                        label={track.title}
                        actions={[{ id: "remove", label: "ลบ" }]}
                        onCommit={() => void removeTrack(i)}
                      >
                        {row}
                      </SwipeRow>
                    </Wall>
                  ) : (
                    row
                  )}
                </motion.li>
              );
            })}
          </AnimatePresence>
        </MotionConfig>
        {drag && drag.to === shown.length ? <li className={styles.dropEnd} aria-hidden="true" /> : null}
      </ol>
      {shown.length === 0 ? <EmptyQueue key={guildId} guildId={guildId} state={state} permission={permission} /> : null}
      <ClearConfirm
        open={confirming}
        count={shown.length}
        onClose={() => setConfirming(false)}
        onConfirm={() => {
          setConfirming(false);
          cleared.current = true;
          void edit({ action: "clear" }, []);
        }}
      />
    </section>
  );
}

function ClearConfirm({
  open,
  count,
  onClose,
  onConfirm,
}: {
  open: boolean;
  count: number;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open) dialog.current?.showModal();
    else dialog.current?.close();
  }, [open]);
  return (
    <dialog ref={dialog} className={styles.dialog} onClose={onClose} aria-labelledby="clear-title">
      <h2 id="clear-title" className={styles.dialogTitle}>
        ล้างคิวทั้งหมด?
      </h2>
      <p className={styles.dialogText}>
        เพลง <span className="num">{count}</span> เพลงในคิวจะหายไป และย้อนกลับไม่ได้ เพลงที่เล่นอยู่ยังเล่นต่อ
      </p>
      <div className={styles.dialogActions}>
        <button type="button" className="btn slim" onClick={onClose}>
          ยกเลิก
        </button>
        <button type="button" className={`btn slim ${styles.danger}`} onClick={onConfirm}>
          ล้างคิว
        </button>
      </div>
    </dialog>
  );
}
