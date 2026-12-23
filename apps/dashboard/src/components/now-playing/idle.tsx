import type { AvatarOutfit } from "@narze/shared";
import type { ReactNode } from "react";
import { GuildAvatar } from "@/components/guild-avatar";

/** In place of the song while nothing plays: the Bot at rest, and what to do about it. `children` sit beside the words. */
export function Idle({ outfit, locked, children }: { outfit?: AvatarOutfit; locked: boolean; children?: ReactNode }) {
  return (
    <div className="idle">
      <GuildAvatar outfit={outfit} size={64} testId="now-avatar" />
      <div>
        <h1 id="now-title" className="song">
          ยังไม่มีเพลงเล่น
        </h1>
        <p className="sub">{locked ? "ตอนนี้ดูได้อย่างเดียว" : "เลือกเพลงแรก แล้วบอทจะเข้าห้องเสียงมาเล่นให้"}</p>
      </div>
      {children}
    </div>
  );
}
