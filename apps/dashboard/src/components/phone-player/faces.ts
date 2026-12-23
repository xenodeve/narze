import type { PlayerState, Track } from "@narze/shared";
import type { ComponentType, ReactNode } from "react";
import type { PhoneMode } from "@/lib/phone-mode";
import type { PlayerView } from "@/lib/use-player";

/** What every mode of the phone's player is given (#198). It fills the box it is in, and nothing else scrolls. */
export interface FaceProps {
  guildId: string;
  player: Extract<PlayerView, { status: "ready" }>;
  state: PlayerState;
  track: Track;
  /** The Queue lies over all of it. */
  covered: boolean;
  /** The two ends of its top row. */
  before: ReactNode;
  after: ReactNode;
  /** Opens the search that adds a song. */
  onAdd: () => void;
}

const LOAD: Record<PhoneMode, () => Promise<{ default: ComponentType<FaceProps> }>> = {
  sheet: () => import("./sheet-face"),
  remote: () => import("./remote-face"),
  split: () => import("./split-face"),
  timeline: () => import("./timeline-face"),
  search: () => import("./search-face"),
};

const loaded = new Map<PhoneMode, ComponentType<FaceProps>>();

/**
 * Loads one mode's code, and no other's (#140). Whoever makes a mode the current one waits for this
 * first: the app shell for the saved one, the player for a new choice. So the player never shows a gap.
 */
export async function loadFace(mode: PhoneMode): Promise<void> {
  if (!loaded.has(mode)) loaded.set(mode, (await LOAD[mode]()).default);
}

export const faceOf = (mode: PhoneMode) => loaded.get(mode);
