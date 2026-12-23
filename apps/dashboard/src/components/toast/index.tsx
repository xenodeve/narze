"use client";

import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { useEffect, useState } from "react";
import styles from "./toast.module.css";

const EASE = [0.23, 1, 0.32, 1] as const;
/** Long enough to read a short Thai sentence twice. */
const SHOWN_MS = 3200;
/** With a button to reach first (#191). */
const SHOWN_WITH_ACTION_MS = 10_000;

/**
 * A short confirmation that floats above the page and leaves on its own (#174). The live region is
 * always in the DOM, so a screen reader hears each message; each message (even a repeat) re-enters.
 */
/** A toast to show; `id` is new per call, so the same text twice still re-enters and restarts. */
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

interface ToastProps {
  message: ToastMessage | null;
  onDone: () => void;
  /** Under the top bar instead: over the song page, whose controls are at the bottom (#193). */
  top?: boolean;
}

export function Toast({ message, onDone, top }: ToastProps) {
  const id = message?.id;
  const shownMs = message?.action ? SHOWN_WITH_ACTION_MS : SHOWN_MS;
  /** The message whose button is under the pointer or focused: it does not leave from there. */
  const [held, setHeld] = useState<number | null>(null);
  useEffect(() => {
    if (id === undefined || held === id) return;
    const timer = setTimeout(onDone, shownMs);
    return () => clearTimeout(timer);
  }, [id, held, shownMs, onDone]);
  return (
    <div className={`${styles.region} ${top ? styles.top : ""}`} role="status" aria-live="polite">
      <MotionConfig reducedMotion="user">
        <AnimatePresence mode="wait">
          {message ? (
            <motion.p
              key={message.id}
              className={`${styles.toast} ${message.action ? styles.withAction : ""}`}
              initial={{ opacity: 0, y: 8, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 4, scale: 0.98 }}
              transition={{ duration: 0.24, ease: EASE }}
            >
              {message.text}
              {message.action ? (
                <button
                  type="button"
                  className={styles.action}
                  onClick={message.action.run}
                  onFocus={() => setHeld(message.id)}
                  onBlur={() => setHeld(null)}
                  onPointerEnter={() => setHeld(message.id)}
                  onPointerLeave={() => setHeld(null)}
                >
                  {message.action.label}
                </button>
              ) : null}
            </motion.p>
          ) : null}
        </AnimatePresence>
      </MotionConfig>
    </div>
  );
}
