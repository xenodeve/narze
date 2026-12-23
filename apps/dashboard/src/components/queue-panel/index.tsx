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
import { ADDED } from "@/components/now-playing/quick-add";
import { formatTime } from "@/components/now-playing/seek";
import { SkeletonRows } from "@/components/skeleton";
import { explain, playInGuild, sendCommand } from "@/lib/control";
import { thaiTime } from "@/lib/format";
import { keysOf } from "@/lib/queue-keys";
import { useTokenHex } from "@/lib/tokens";
import type { PlayerView } from "@/lib/use-player";
import styles from "./queue-panel.module.css";

/** DESIGN.md §7: `row` 360 ms in from −6px, a reorder glides 320 ms, both on `--ease`. */
const EASE = [0.23, 1, 0.32, 1] as const;
const ROW = { duration: 0.36, ease: EASE, layout: { duration: 0.32, ease: EASE } };
/** A removed row fades and folds its height, so the rows below close up instead of snapping. */
const EXIT = { duration: 0.24, ease: EASE };

// Touch: swipe a row to remove it (the supplied SwipeRow); client-only, like every supplied canvas/gesture.
const SwipeRow = dynamic(() => import("@/components/vendor/swipe-row/SwipeRow"), { ssr: false });

// A Queue with songs never loads it (#187).
const EmptyQueue = dynamic(() => import("./empty-queue").then((m) => m.EmptyQueue), {
  ssr: false,
  loading: () => (
    <div role="status" aria-busy="true" aria-label="กำลังโหลดเพลงแนะนำ">
      <SkeletonRows rows={3} />
    </div>
  ),
});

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
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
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
  };

  /** From the empty Queue's songs, in the words of the quick-add (#195). The row that comes shows it was added. */
  const add = async (title: string, uri: string) => {
    setMessage(null);
    setAnnounce("");
    const result = await playInGuild(guildId, uri);
    if (result.ok) setAnnounce(ADDED.add(title));
    else setMessage(result.text ?? "เพิ่มไม่สำเร็จ");
  };

  /** Every edit names its track: an index alone may point at another one by the time it lands. */
  const removeTrack = (index: number) =>
    void edit({ action: "remove", index, uri: shown[index]?.uri ?? "" }, removeAt(shown, index));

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
   * Pointer drag on the handle: the drop index is where the pointer sits between row midpoints.
   * The handle captures the pointer, so the drag follows it outside the list; a cancelled pointer
   * (a scroll gesture, a system dialog) ends the drag without moving anything.
   */
  const startDrag = (from: number) => (e: React.PointerEvent<HTMLButtonElement>) => {
    keepFromSwipe(e);
    if (!canEdit || e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget;
    // Only the rows in the queue now: a removed row is still in the DOM while it folds away (#174).
    const live = new Set(keys);
    const rows = [...(list.current?.querySelectorAll<HTMLElement>("[data-row]") ?? [])].filter((row) =>
      live.has(row.dataset.key ?? ""),
    );
    const targetAt = (y: number) => {
      const index = rows.findIndex((row) => {
        const box = row.getBoundingClientRect();
        return y < box.top + box.height / 2;
      });
      return index === -1 ? rows.length : index;
    };
    let to = from;
    const onMove = (ev: PointerEvent) => {
      const next = targetAt(ev.clientY);
      if (next === to) return;
      to = next;
      setDrag({ from, to });
    };
    const stop = () => {
      handle.removeEventListener("pointermove", onMove);
      handle.removeEventListener("pointerup", onUp);
      handle.removeEventListener("pointercancel", stop);
      endDrag.current = null;
      setDrag(null);
    };
    const onUp = (ev: PointerEvent) => {
      stop();
      move(from, targetAt(ev.clientY));
    };
    endDrag.current?.();
    endDrag.current = stop;
    handle.setPointerCapture(e.pointerId);
    handle.addEventListener("pointermove", onMove);
    handle.addEventListener("pointerup", onUp);
    handle.addEventListener("pointercancel", stop);
    setDrag({ from, to });
  };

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
  }, [keys]);

  return (
    <section className={styles.panel} aria-labelledby="queue-title">
      <div className={styles.head} data-empty={shown.length === 0 || undefined}>
        <h2 ref={heading} id="queue-title" tabIndex={-1}>
          {shown.length > 0 ? (
            <>
              ถัดไป <span className="num">{shown.length} เพลง</span>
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
        <p role="alert" className={styles.message}>
          {message}
        </p>
      ) : null}
      {shown.length === 0 ? (
        <EmptyQueue key={guildId} guildId={guildId} state={state} permission={permission} onAdd={add} />
      ) : null}
      {/* Always here, so the last row folds away like any other. */}
      <ol ref={list} data-testid="queue">
        {/* DESIGN.md §7 (#174): a new track drops in (`row`), a removed one folds away, a reorder
              glides (`layout`, 320 ms). initial={false}: rows already there do not replay on mount. */}
        <MotionConfig reducedMotion="user">
          <AnimatePresence initial={false}>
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
                      onClick={() => removeTrack(i)}
                    />
                  ) : null}
                </div>
              );
              return (
                <motion.li
                  key={key}
                  layout="position"
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, height: 0, transition: EXIT }}
                  transition={ROW}
                  data-row
                  data-key={key}
                  data-testid="queue-row"
                  // Announced by `queue:jump`: it animates out before the update (spec #39).
                  data-jumping={jumping === i ? "" : undefined}
                  data-dragging={drag?.from === i ? "" : undefined}
                  data-drop-before={drag && drag.to === i && drag.to !== drag.from ? "" : undefined}
                  className={styles.item}
                >
                  {canEdit ? (
                    <SwipeRow
                      direction="left"
                      height={i === shown.length - 1 ? 64 : 63}
                      radius={0}
                      rowColor="var(--row, var(--bg))"
                      drawerColor={danger}
                      actionColor={danger}
                      textColor="var(--ink)"
                      label={track.title}
                      actions={[{ id: "remove", label: "ลบ" }]}
                      onCommit={() => removeTrack(i)}
                    >
                      {row}
                    </SwipeRow>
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
