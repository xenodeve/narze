"use client";

import { useState } from "react";
import { initial } from "@/lib/format";
import styles from "./guild-icon.module.css";

/** Behind a white letter, each at 4.5:1 or more (#207). */
const TINTS = ["#3d5a80", "#6a040f", "#344e41", "#8a5a2b", "#5b3f7a", "#1f6068", "#7a3b56", "#386641"];

/** The same tint for a server every time: its id ends in a counter and the machine that made it, so all digits count. */
const tintOf = (guildId: string) => TINTS[[...guildId].reduce((sum, digit) => sum * 7 + Number(digit), 0) % 8];

/**
 * A server's own Discord icon (#166, #170). A server without an icon, or one the CDN cannot serve,
 * shows its first letter on its own tint. Every list of servers uses this, so they read the same
 * everywhere.
 */
export function GuildIcon({
  guildId,
  name,
  iconUrl,
  size,
}: {
  guildId: string;
  name: string;
  iconUrl: string | null | undefined;
  size: number;
}) {
  // The URL that failed, not a flag: a server that changes its icon gets a fresh try.
  const [failed, setFailed] = useState<string | null>(null);
  const box = { width: size, height: size };
  if (iconUrl && iconUrl !== failed) {
    return (
      // biome-ignore lint/performance/noImgElement: a small guild icon from Discord's CDN; next/image would add remote-pattern config for no gain
      <img
        className={styles.icon}
        style={box}
        src={iconUrl}
        width={size}
        height={size}
        alt=""
        loading="lazy"
        decoding="async"
        onError={() => setFailed(iconUrl)}
        data-testid="guild-icon"
        data-guild-id={guildId}
      />
    );
  }
  return (
    <span
      className={styles.monogram}
      style={{ ...box, fontSize: size * 0.42, background: tintOf(guildId) }}
      aria-hidden="true"
      data-testid="guild-icon-monogram"
      data-guild-id={guildId}
    >
      {initial(name.trim()).toUpperCase()}
    </span>
  );
}
