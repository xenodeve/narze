"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { CatalogSearch } from "@/components/catalog";
import { LockReason } from "@/components/controls/parts";
import { artistsOf, OftenList, useOften } from "@/components/often";
import { inPlace } from "@/components/part";
import { Sheet } from "@/components/sheet";
import { SkeletonRows } from "@/components/skeleton";
import { addSong } from "@/lib/add-song";
import { lift } from "@/lib/slide";
import { usePassingMessage, usePlayback } from "@/lib/use-playback";
import type { FaceProps } from "./faces";
import shared from "./phone-player.module.css";
import styles from "./search-face.module.css";
import { SongStrip } from "./song-strip";

// Loaded when the Queue is first opened (#140).
const QueueAndKeys = inPlace(
  dynamic(() => import("./queue-body").then((m) => m.QueueAndKeys), {
    ssr: false,
    loading: () => <SkeletonRows rows={4} />,
  }),
);

/** What the server plays most, before anything is typed. */
const SHOWN = 6;

/** Search first (#198): the field at the bottom edge, what it finds above it, and the song in one line on top. */
export default function SearchFace({ guildId, player, state, track }: FaceProps) {
  const { permission } = player;
  const { canControl } = permission;
  const playback = usePlayback(guildId, state);
  const { message, dismiss } = playback;
  usePassingMessage(message, dismiss);
  const [queue, setQueue] = useState(false);
  const often = useOften(guildId, SHOWN);
  const face = useRef<HTMLDivElement>(null);

  // A phone's keyboard lies over the bottom of the page without making it shorter: the field moves up by that much.
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    let was = 0;
    const fit = () => {
      const el = face.current;
      // Zoomed in, what is out of sight is not the keyboard's.
      const covered = view.scale > 1 ? 0 : Math.max(0, Math.round(window.innerHeight - view.height - view.offsetTop));
      // It says so on every scroll as well.
      if (!el || covered === was) return;
      was = covered;
      const field = el.querySelector("input")?.parentElement;
      const land = field && lift(field);
      el.style.setProperty("--keyboard", `${covered}px`);
      // Less than any keyboard is the browser's own bars, coming and going.
      const typing = covered > 120;
      el.toggleAttribute("data-typing", typing);
      if (typing) el.setAttribute("data-typed", "");
      land?.(160);
    };
    fit();
    view.addEventListener("resize", fit);
    view.addEventListener("scroll", fit);
    return () => {
      view.removeEventListener("resize", fit);
      view.removeEventListener("scroll", fit);
    };
  }, []);

  const songs = <OftenList guildId={guildId} songs={often} limit={SHOWN} />;
  const openQueue = (
    <button type="button" className="btn slim" onClick={() => setQueue(true)} aria-haspopup="dialog">
      คิว <span className="num">{state.queue.length}</span>
    </button>
  );
  return (
    <div ref={face} className={styles.face}>
      <div className={styles.now}>
        <SongStrip heading state={state} track={track} permission={permission} playback={playback} />
        {message ? (
          <p role="alert" className={`enter ${shared.message} ${shared.inset}`} data-testid="control-message">
            {message}
          </p>
        ) : null}
      </div>
      <div className={styles.results} data-own-scroll>
        {canControl ? (
          <CatalogSearch
            guildId={guildId}
            top
            onPlay={(song) => addSong({ id: guildId }, song)}
            idle={songs}
            foot={(search, typed) => (
              <div className={styles.tips}>
                {/* biome-ignore lint/a11y/useSemanticElements: a fieldset cannot be a flex row in every browser we support */}
                <div className="tabs" role="group" aria-label="ลองค้น">
                  {typed
                    ? null
                    : artistsOf(often).map((name) => (
                        <button key={name} type="button" onClick={() => search(name)}>
                          {name}
                        </button>
                      ))}
                </div>
                {openQueue}
              </div>
            )}
          />
        ) : (
          <>
            <LockReason permission={permission} testId="control-reason" />
            {songs}
          </>
        )}
      </div>
      {canControl ? null : <div className={`${shared.foot} ${styles.foot}`}>{openQueue}</div>}
      <Sheet open={queue} title="คิวและปุ่มควบคุม" onClose={() => setQueue(false)}>
        <QueueAndKeys guildId={guildId} player={player} state={state} playback={playback} />
      </Sheet>
    </div>
  );
}
