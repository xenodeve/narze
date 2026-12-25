"use client";

import { Component, type ComponentType, type ReactNode } from "react";
import { LoadError, reload } from "@/components/load-error";
import toast from "@/components/toast/toast.module.css";

const LOST = "โหลดส่วนนี้ไม่สำเร็จ";
/** Said where the part would be. */
export const lost = <LoadError>{LOST}</LoadError>;

/** Not Next's `catchError`, which adds 3 KB to every page (#140). */
class Wall extends Component<{ instead: ReactNode; children: ReactNode }, { broken: boolean }> {
  override state = { broken: false };
  static getDerivedStateFromError = () => ({ broken: true });
  override render() {
    return this.state.broken ? this.props.instead : this.props.children;
  }
}

/*
 * For every part whose code loads late (#227). When that cannot be had, because the network is away or a deploy
 * took the old files, only this part is missing: without a wall around it the whole page goes. The buttons load
 * the page again: React does not ask a second time for a part that failed.
 */
const walled =
  (instead?: ReactNode) =>
  <P extends object>(Late: ComponentType<P>) =>
  (props: P & { children?: ReactNode }) => (
    <Wall instead={instead === undefined ? props.children : instead}>
      <Late {...props} />
    </Wall>
  );

/** It has a place in the page: said there. */
export const inPlace = walled(lost);

/** It lies over the page: said where a toast is. */
export const floating = walled(
  <div className={toast.region} role="alert">
    <div className={toast.toast}>
      <span>{LOST}</span>
      <button type="button" className={toast.action} onClick={reload}>
        ลองอีกครั้ง
      </button>
    </div>
  </div>,
);

/** A drawing, or an extra that nothing depends on: it is only not there. */
export const extra = walled(null);

/** It only adds to what is in it, which stays without it. */
export const around = walled();
