"use client";

import { CHART_SHOWN, type Chart, type ChartEntry, type ChartRegion, ChartSchema } from "@narze/shared";
import { useEffect, useId, useState } from "react";
import { PickRow } from "@/components/pick-row";
import type { PlayTarget } from "@/components/select-server";
import { Tabs } from "@/components/tabs";
import { answer, apiGet, parsed } from "@/lib/api";
import styles from "./charts.module.css";

const REGIONS: Array<{ value: ChartRegion; label: string }> = [
  { value: "th", label: "ไทย" },
  { value: "us", label: "สหรัฐฯ" },
];

/** The chart, or "unavailable" when the Backend has none to give (ADR-0010: never made up). */
async function getChart(region: ChartRegion): Promise<Chart | "unavailable"> {
  return (await parsed<Chart>(await answer(apiGet(`/api/charts/${region}`)), ChartSchema)) ?? "unavailable";
}

const updatedOn = (ms: number) => new Date(ms).toLocaleDateString("th-TH", { day: "numeric", month: "short" });

const MOVES: Record<NonNullable<ChartEntry["movement"]>, { mark: string; label: string }> = {
  up: { mark: "▲", label: "ขึ้น" },
  down: { mark: "▼", label: "ลง" },
  same: { mark: "–", label: "เท่าเดิม" },
  new: { mark: "ใหม่", label: "เข้าชาร์ตใหม่" },
};

/** Its rank and how it moved, before the artist. */
function Rank({ entry }: { entry: ChartEntry }) {
  const move = entry.movement ? MOVES[entry.movement] : null;
  const from = entry.previousRank ? ` จากอันดับ ${entry.previousRank}` : "";
  return (
    <>
      <span className="num">{entry.rank}</span>{" "}
      {move ? (
        // Thai stays out of the mono face (DESIGN.md rule 4): only the arrows are mono.
        <span
          className={entry.movement === "new" ? undefined : "mono"}
          data-move={entry.movement}
          title={`${move.label}${from} เทียบกับรอบอัปเดตก่อน`}
        >
          {move.mark}
        </span>
      ) : null}{" "}
      {entry.artist}
    </>
  );
}

/** The exact Spotify track when we know it; otherwise the words, like a typed play. */
const queryOf = (entry: ChartEntry) => entry.spotifyUrl ?? `${entry.title} ${entry.artist}`;

/** Spec #53, #72, #117: the chart on Search before anything is typed (#185); a song is a click away from playing. */
export function ChartPanel({ guildId, onPlay }: { guildId?: string; onPlay: (target: PlayTarget) => void }) {
  const id = useId();
  const [region, setRegion] = useState<ChartRegion>("th");
  // Each region's chart is kept for the visit: switching tabs back shows it at once.
  const [charts, setCharts] = useState<Partial<Record<ChartRegion, Chart | "unavailable">>>({});
  const chart = charts[region] ?? null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a region change fetches; storing an answer in `charts` must not (#161, a refetch loop on 503)
  useEffect(() => {
    // A chart is kept for the visit; "unavailable" is not, so coming back to the tab tries again.
    if (charts[region] && charts[region] !== "unavailable") return;
    let current = true;
    void getChart(region).then((c) => current && setCharts((all) => ({ ...all, [region]: c })));
    return () => {
      current = false;
    };
  }, [region]);
  return (
    <section aria-labelledby={id}>
      <div className={styles.head}>
        <h2 id={id} className="lead">
          ชาร์ตเพลง
        </h2>
        <Tabs label="ประเทศ" value={region} onChange={setRegion} items={REGIONS} />
      </div>
      {chart === null ? null : chart === "unavailable" ? (
        <p role="status" className="empty">
          ชาร์ตนี้ยังโหลดไม่ได้ แหล่งข้อมูลไม่ตอบ ลองใหม่ภายหลัง
        </p>
      ) : (
        <>
          <ol className={styles.rows}>
            {chart.entries.slice(0, CHART_SHOWN).map((entry) => (
              <PickRow
                key={entry.rank}
                guildId={guildId}
                song={{ title: entry.title, artist: entry.artist, artwork: entry.artwork, uri: queryOf(entry) }}
                note={<Rank entry={entry} />}
                onPlay={onPlay}
                testId="chart-entry"
              />
            ))}
          </ol>
          <p className={styles.source}>
            <span className="mono">Apple Music · {chart.title}</span>
            {chart.stale ? ` · แหล่งข้อมูลไม่ตอบ แสดงชุดเมื่อ ${updatedOn(chart.fetchedAt)}` : ""}
          </p>
        </>
      )}
    </section>
  );
}
