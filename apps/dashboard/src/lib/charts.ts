import { type Chart, type ChartEntry, type ChartRegion, ChartSchema } from "@narze/shared";
import { answer, apiGet, parsed } from "./api";

/** The chart, or "unavailable" when the Backend has none to give (ADR-0010: never made up). */
export async function getChart(region: ChartRegion): Promise<Chart | "unavailable"> {
  return (await parsed<Chart>(await answer(apiGet(`/api/charts/${region}`)), ChartSchema)) ?? "unavailable";
}

/** The exact Spotify track when we know it; otherwise the words, like a typed play. */
export const queryOf = (entry: ChartEntry) => entry.spotifyUrl ?? `${entry.title} ${entry.artist}`;
