import type { Track } from "@narze/shared";
import type { ReactNode } from "react";
import { LikeButton, libraryTrack } from "@/components/like-button";

/** The song's title, artist and who asked for it, with the heart beside them. `children` go before the heart. */
export function Meta({ track, children }: { track: Track; children?: ReactNode }) {
  return (
    <div className="meta">
      <div>
        <h1 id="now-title" key={track.uri} className="song" data-testid="now-title">
          {track.title}
        </h1>
        <p className="sub">{track.author || "ไม่ทราบชื่อศิลปิน"}</p>
        <p className="by">ขอโดย {track.requester.name}</p>
      </div>
      <div className="marks">
        {children}
        <LikeButton track={libraryTrack(track)} />
      </div>
    </div>
  );
}
