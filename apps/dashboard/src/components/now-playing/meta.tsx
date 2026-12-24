import type { Track } from "@narze/shared";
import type { ReactNode } from "react";
import { LikeButton, libraryTrack } from "@/components/like-button";
import { SWAP, useFade } from "@/lib/use-fade";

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
  const words = useFade<HTMLDivElement>(track.uri, SWAP);
  return (
    <div className="meta">
      <div ref={words}>
        <Heading {...own} className="song">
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
