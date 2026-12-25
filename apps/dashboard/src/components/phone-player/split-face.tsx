"use client";

import dynamic from "next/dynamic";
import { type CSSProperties, useState } from "react";
import { LockReason, Transport, Volume } from "@/components/controls/parts";
import { useCover } from "@/components/cover";
import { QuickAdd } from "@/components/now-playing/quick-add";
import { Seek } from "@/components/now-playing/seek";
import { Often } from "@/components/often";
import { inPlace } from "@/components/part";
import { QueuePanel } from "@/components/queue-panel";
import { SkeletonRows } from "@/components/skeleton";
import { Tabs } from "@/components/tabs";
import { addSong } from "@/lib/add-song";
import { useMood } from "@/lib/mood";
import { useFade } from "@/lib/use-fade";
import { usePassingMessage, usePlayback } from "@/lib/use-playback";
import type { FaceProps } from "./faces";
import { PastList, usePast } from "./past-list";
import shared from "./phone-player.module.css";
import { SongBeside } from "./song-strip";
import styles from "./split-face.module.css";

// Loaded when its tab is first chosen (#140).
const ChartPanel = inPlace(
  dynamic(() => import("@/components/charts").then((m) => m.ChartPanel), {
    ssr: false,
    loading: () => <SkeletonRows rows={4} />,
  }),
);

type Half = "queue" | "add" | "chart" | "past";

/** The split screen (#198): the song and its controls above; the Queue, a search, the chart or the history below, which alone scroll. */
export default function SplitFace({ guildId, player, state, track }: FaceProps) {
  const { permission } = player;
  const { canControl } = permission;
  const playback = usePlayback(guildId, state);
  const { message, run, dismiss } = playback;
  usePassingMessage(message, dismiss);
  const [picture] = useCover(track.artworkUrl, track.uri);
  const mood = useMood(track, picture?.src);
  const [half, setHalf] = useState<Half>("queue");
  const box = useFade<HTMLDivElement>(half);
  return (
    <div className={styles.split}>
      <section
        className={`${styles.top} ${shared.glow}`}
        style={{ "--mood": mood } as CSSProperties}
        aria-label="เพลงที่เล่นอยู่"
      >
        <SongBeside by track={track} message={message} />
        <Seek
          key={track.uri}
          state={state}
          onSeek={canControl ? (positionMs) => run({ action: "seek", positionMs }) : undefined}
        />
        {canControl ? (
          <>
            <Transport state={state} playback={playback} />
            <Volume state={state} run={run} />
          </>
        ) : (
          <LockReason permission={permission} testId="control-reason" />
        )}
      </section>
      <div className={styles.tabs}>
        <Tabs
          label="ส่วนล่าง"
          value={half}
          onChange={setHalf}
          items={[
            { value: "queue", label: `คิว ${state.queue.length}` },
            { value: "add", label: "เพิ่มเพลง" },
            { value: "chart", label: "ชาร์ต" },
            { value: "past", label: "ประวัติ" },
          ]}
        />
      </div>
      {/* Its own box each time, so every half starts at its top. */}
      <div ref={box} key={half} className={styles.half} role="tabpanel" aria-label={HALVES[half]} data-own-scroll>
        {half === "queue" ? (
          <QueuePanel guildId={guildId} player={player} />
        ) : half === "add" ? (
          <QuickAdd guildId={guildId} idle={(play) => <Often guildId={guildId} limit={6} onPlay={play} />} />
        ) : half === "chart" ? (
          <ChartPanel guildId={guildId} onPlay={(song) => addSong({ id: guildId }, song)} />
        ) : (
          <PastSongs guildId={guildId} state={state} canControl={canControl} />
        )}
      </div>
    </div>
  );
}

const HALVES: Record<Half, string> = { queue: "คิว", add: "เพิ่มเพลง", chart: "ชาร์ต", past: "ประวัติ" };

function PastSongs({ guildId, state, canControl }: Pick<FaceProps, "guildId" | "state"> & { canControl: boolean }) {
  return <PastList guildId={guildId} past={usePast(guildId, state)} canControl={canControl} />;
}
