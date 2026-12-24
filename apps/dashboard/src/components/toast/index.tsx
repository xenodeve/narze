"use client";

import { AnimatePresence, MotionConfig, motion, useIsPresent } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { useFade } from "@/lib/use-fade";
import { useFocusHandover } from "@/lib/use-focus-handover";
import styles from "./toast.module.css";

const EASE = [0.23, 1, 0.32, 1] as const;
/** Long enough to read a short Thai sentence twice. */
const SHOWN_MS = 3200;
/** With a button to reach first (#191). */
const SHOWN_WITH_ACTION_MS = 10_000;

/** A toast to show. A new `id` enters as a new one, even with the same text; with the same `id` the words change in place. */
export interface ToastMessage {
  text: string;
  id: number;
  /** One button beside the text, such as undo; the message stays longer for it (#191). */
  action?: ToastAction;
}
export interface ToastAction {
  label: string;
  run: () => void;
}

/** A fresh toast message (a new id every call). */
export const toastOf = (text: string, action?: ToastAction): ToastMessage => ({
  text,
  id: Date.now() + Math.random(),
  action,
});

/**
 * A short confirmation that floats above the page and leaves on its own (#174). The live region is
 * always in the DOM, so a screen reader hears each message.
 */
export function Toast({ message, onDone }: { message: ToastMessage | null; onDone: () => void }) {
  const id = message?.id;
  const text = message?.text;
  /** The message whose button is under the pointer or focused: it does not leave from there. */
  const [held, setHeld] = useState<number | null>(null);
  // Only while there is one: a button that was pressed is gone, and never says that focus left it.
  const action = message?.action !== undefined;
  const stays = action && held === id;
  // biome-ignore lint/correctness/useExhaustiveDependencies: new words are read from the start
  useEffect(() => {
    if (id === undefined || stays) return;
    const timer = setTimeout(onDone, action ? SHOWN_WITH_ACTION_MS : SHOWN_MS);
    return () => clearTimeout(timer);
  }, [id, text, action, stays, onDone]);
  return (
    <div className={styles.region} role="status" aria-live="polite">
      <MotionConfig reducedMotion="user">
        <AnimatePresence>{message ? <Pill key={message.id} message={message} hold={setHeld} /> : null}</AnimatePresence>
      </MotionConfig>
    </div>
  );
}

function Pill({ message, hold }: { message: ToastMessage; hold: (id: number | null) => void }) {
  return (
    <motion.p
      className={styles.toast}
      // On its way out it takes no press: its button is about the message before.
      inert={!useIsPresent()}
      initial={{ opacity: 0, y: "var(--from)", scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: "var(--to)", scale: 0.98, transition: { duration: 0.16, ease: EASE } }}
      transition={{ duration: 0.24, ease: EASE }}
    >
      <Words text={message.text} />
      {message.action ? <Action {...message.action} hold={(on) => hold(on ? message.id : null)} /> : null}
    </motion.p>
  );
}

/** Gone once pressed: the keyboard goes on from the page, or from the dialog the message is in (#212). */
function Action({ label, run, hold }: ToastAction & { hold: (on: boolean) => void }) {
  const button = useRef<HTMLButtonElement>(null);
  useFocusHandover(button, (leaving) => leaving.closest("dialog")?.querySelector<HTMLElement>("button, input"));
  return (
    <button
      ref={button}
      type="button"
      className={styles.action}
      onClick={run}
      onFocus={() => hold(true)}
      onBlur={() => hold(false)}
      onPointerEnter={() => hold(true)}
      onPointerLeave={() => hold(false)}
    >
      {label}
    </button>
  );
}

function Words({ text }: { text: string }) {
  return <span ref={useFade<HTMLSpanElement>(text)}>{text}</span>;
}
