"use client";

import { Component, type ComponentType, type ReactNode, useEffect } from "react";
import { LoadError, reload } from "@/components/load-error";
import toast from "@/components/toast/toast.module.css";

const LOST = "โหลดส่วนนี้ไม่สำเร็จ";
/** Said where the part would be. */
export const lost = <LoadError>{LOST}</LoadError>;

/** Not Next's `catchError`, which adds 3 KB to every page (#140). */
export class Wall extends Component<{ instead: ReactNode; children: ReactNode }, { broken?: boolean }> {
  override state: { broken?: boolean } = {};
  static getDerivedStateFromError = () => ({ broken: true });
  override render() {
    return this.state.broken ? this.props.instead : this.props.children;
  }
}

/** What lies over the page can be closed; whoever opened it may wait for that. */
interface Closes {
  open?: boolean;
  onClose?: () => void;
}

/** Where a toast is. In place of something that closes, it leaves like one with a button, and closes it. */
function Over({ open, onClose }: Closes) {
  // biome-ignore lint/correctness/useExhaustiveDependencies: counted from when it was opened, also once more while it leaves
  useEffect(() => {
    const timer = onClose && setTimeout(onClose, 10_000);
    return () => clearTimeout(timer);
  }, [open]);
  return (
    <div className={toast.region} role="alert">
      <div className={toast.toast}>
        <span>{LOST}</span>
        <button type="button" className={toast.action} onClick={reload}>
          ลองอีกครั้ง
        </button>
      </div>
    </div>
  );
}

/*
 * For every part whose code loads late (#227). When that cannot be had, because the network is away or a deploy
 * took the old files, only this part is missing: without a wall around it the whole page goes. The buttons load
 * the page again: React does not ask a second time for a part that failed.
 */
const walled =
  (Instead: ComponentType<Closes>) =>
  <P extends object>(Late: ComponentType<P>) =>
  (props: P & Closes) => (
    <Wall instead={<Instead {...props} />}>
      <Late {...props} />
    </Wall>
  );

/** It has a place in the page: said there. */
export const inPlace = walled(() => lost);

/** It lies over the page: said there too. */
export const floating = walled(Over);

/** A drawing, or an extra that nothing depends on: it is only not there. */
export const extra = walled(() => null);
