import type { Track } from "@narze/shared";
import type { ReactNode } from "react";
import { LikeButton, libraryTrack } from "@/components/like-button";

/** The song's title, artist and who asked for it, with the heart beside them. `children` go before the heart. */
export function Meta({
  track,
  heading: Heading = "h1",
  children,
}: {
  track: Track;
  /** `h1` names the page; a page with a title of its own passes a lower one. */
  heading?: "h1" | "h3";
  children?: ReactNode;
}) {
  const own = Heading === "h1" ? { id: "now-title", "data-testid": "now-title" } : {};
  return (
    <div className="meta">
      <div>
        <Heading {...own} key={track.uri} className="song">
          {track.title}
        </Heading>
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
