"use client";

import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { type ReactNode, useEffect, useRef } from "react";
import { IconButton } from "@/components/icon";
import { usePresence } from "@/lib/use-presence";
import styles from "./sheet.module.css";

/** Its slide in sheet.module.css (--t2), and a little more so it always ends. */
const SLIDE_MS = 360;

interface SheetProps {
  open: boolean;
  title: string;
  /** As tall as it gets while its field has text: what a search finds comes and goes. */
  tall?: boolean;
  onClose: () => void;
  children: ReactNode;
}

/** A question or a list over the page, from the bottom edge. A native <dialog>: focus and Escape come with it. */
export function Sheet({ open, ...rest }: SheetProps) {
  const { value } = usePresence(open ? true : null, SLIDE_MS);
  return value ? <Box open={open} {...rest} /> : null;
}

function Box({ open, title, tall, onClose, children }: SheetProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    // showModal() would throw on an open one.
    if (!open) dialog.current?.close();
    else if (!dialog.current?.open) dialog.current?.showModal();
  }, [open]);
  return (
    <dialog
      ref={dialog}
      className={styles.sheet}
      data-tall={tall || undefined}
      // A press outside closes it too, where the browser knows how.
      closedby="any"
      aria-label={title}
      onClose={onClose}
    >
      <div className={styles.head}>
        <h2>{title}</h2>
        <IconButton icon={Cancel01Icon} label="ปิด" onClick={onClose} />
      </div>
      <div className={styles.body}>{children}</div>
    </dialog>
  );
}
