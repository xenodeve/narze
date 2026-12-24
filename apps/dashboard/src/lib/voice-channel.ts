"use client";

/**
 * Where the Bot goes for a Guild's first song (spec #86), kept by the part of the page that asks an owner:
 * the channel already chosen, and a question for when the Bot needs one and none is known.
 */
interface Chooser {
  chosen: string | null;
  /** The channel picked; null when they closed the question. */
  ask: () => Promise<string | null>;
}

const choosers = new Map<string, Chooser>();

/** Puts `chooser` on screen for a Guild, until the returned function is called. */
export function offerVoiceChannel(guildId: string, chooser: Chooser): () => void {
  choosers.set(guildId, chooser);
  return () => {
    if (choosers.get(guildId) === chooser) choosers.delete(guildId);
  };
}

export const voiceChannelOf = (guildId: string): Chooser | undefined => choosers.get(guildId);
