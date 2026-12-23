"use client";

import { useEffect, useRef } from "react";
import { Suggestions } from "@/components/catalog/suggestions";
import { LockReason } from "@/components/controls/parts";
import { QuickAdd } from "@/components/now-playing/quick-add";
import { usePlayback } from "@/lib/use-playback";
import { FaceHead } from "./face-parts";
import type { FaceProps } from "./faces";
import shared from "./phone-player.module.css";
import styles from "./search-face.module.css";
import { SongStrip } from "./song-strip";

/** Search first (#198): the field at the bottom edge, what it finds above it, and the song in one line on top. */
export default function SearchFace({ guildId, player, state, track, before, after }: FaceProps) {
  const { permission, voice } = player;
  const playback = usePlayback(guildId, state);
  const face = useRef<HTMLDivElement>(null);

  // A phone's keyboard lies over the bottom of the page without making it shorter: the field moves up by that much.
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const fit = () => {
      // Zoomed in, what is out of sight is not the keyboard's.
      const covered = view.scale > 1 ? 0 : Math.round(window.innerHeight - view.height - view.offsetTop);
      face.current?.style.setProperty("--keyboard", `${Math.max(0, covered)}px`);
      // Less than any keyboard is the browser's own bars, coming and going.
      face.current?.toggleAttribute("data-typing", covered > 120);
    };
    fit();
    view.addEventListener("resize", fit);
    view.addEventListener("scroll", fit);
    return () => {
      view.removeEventListener("resize", fit);
      view.removeEventListener("scroll", fit);
    };
  }, []);

  return (
    <div ref={face} className={styles.face}>
      <FaceHead state={state} voice={voice} before={before} after={after} />
      <SongStrip heading="h1" state={state} track={track} permission={permission} playback={playback} />
      {permission.canControl ? null : (
        <LockReason className={shared.reason} permission={permission} testId="control-reason" />
      )}
      {playback.message ? (
        <p role="alert" className={shared.message} data-testid="control-message">
          {playback.message}
        </p>
      ) : null}
      <div className={styles.results} data-own-scroll>
        <QuickAdd
          guildId={guildId}
          fieldLast
          // The search says why nothing can be added too, and that is above already.
          top={permission.canControl}
          idle={(play) => <Suggestions guildId={guildId} play={play} />}
        />
      </div>
    </div>
  );
}
