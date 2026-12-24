import type { AvatarOutfit } from "@narze/shared";
import type { ReactNode } from "react";
import { GuildAvatar } from "@/components/guild-avatar";

/** In place of the song while nothing plays: the Bot at rest, and what to do about it. `children` sit beside the words. */
export function Idle({
  outfit,
  locked,
  heading: Heading = "h1",
  children,
}: {
  outfit?: AvatarOutfit;
  locked: boolean;
  /** As in `Meta`: a page with a title of its own passes a lower one. */
  heading?: "h1" | "h2" | "h3";
  children?: ReactNode;
}) {
  return (
    <div className="idle">
      <GuildAvatar outfit={outfit} size={64} testId="now-avatar" />
      <div>
        <Heading id={Heading === "h1" ? "now-title" : undefined} className="song">
          ยังไม่มีเพลงเล่น
        </Heading>
        <p className="sub">{locked ? "ตอนนี้ดูได้อย่างเดียว" : "เลือกเพลงแรก แล้วบอทจะเข้าห้องเสียงมาเล่นให้"}</p>
      </div>
      {children}
    </div>
  );
}
