"use client";

import { standInIndex } from "@narze/shared/stand-in";

/** A picture and how far down its square crop sits, in percent (0 top, 100 bottom). */
export interface Picture {
  src: string;
  y: number;
}

const picture = (n: number, y: number): Picture => ({ src: `/art/art-${String(n).padStart(2, "0")}.jpg`, y });

/**
 * The picture set (#192, DESIGN.md §4), as the sign-in page's two rows of eight. The files are other
 * artists' work and live outside the repo; only their crops are kept here, set per picture so that
 * each subject stays in its square.
 */
export const ART_ROWS: Picture[][] = [
  [38, 60, 46, 50, 32, 48, 32, 45].map((y, i) => picture(i + 1, y)),
  [45, 50, 50, 40, 34, 42, 72, 42].map((y, i) => picture(i + 9, y)),
];
const ART = ART_ROWS.flat();

/** Whether this build has the pictures; the root layout writes it on <html>. */
export const hasArt = (): boolean =>
  typeof document !== "undefined" && document.documentElement.hasAttribute("data-art");

/** The picture for a song without artwork, always the same one for the same song; null without the set. */
export const standIn = (uri: string): Picture | null =>
  hasArt() ? (ART[standInIndex(uri, ART.length)] ?? null) : null;
