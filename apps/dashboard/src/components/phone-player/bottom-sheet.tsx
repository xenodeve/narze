"use client";

import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { type ReactNode, useEffect, useRef } from "react";
import { usePresence } from "@/lib/use-presence";
import styles from "./phone-player.module.css";

interface BottomSheetProps {
  open: boolean;
  title: string;
  /** As tall as the player: for a search, whose results come and go. */
  tall?: boolean;
  onClose: () => void;
  children: ReactNode;
}

/** A question over the phone's player, from the bottom edge. A native <dialog>: focus and Escape come with it. */
export function BottomSheet({ open, ...rest }: BottomSheetProps) {
  const { value } = usePresence(open ? true : null);
  return value ? <Sheet open={open} {...rest} /> : null;
}

function Sheet({ open, title, tall, onClose, children }: BottomSheetProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    // showModal() would throw on an open one.
    if (!open) dialog.current?.close();
    else if (!dialog.current?.open) dialog.current?.showModal();
  }, [open]);
  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      data-tall={tall || undefined}
      // A press outside closes it too, where the browser knows how.
      closedby="any"
      aria-label={title}
      onClose={onClose}
    >
      <div className={styles.dialogHead}>
        <h2 className={styles.dialogTitle}>{title}</h2>
        <button type="button" className={styles.key} onClick={onClose} aria-label="ปิด" title="ปิด">
          <HugeiconsIcon icon={Cancel01Icon} size={20} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>
      {children}
    </dialog>
  );
}
