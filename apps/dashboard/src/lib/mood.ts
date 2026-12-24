"use client";

import type { Track } from "@narze/shared";
import { useEffect, useState } from "react";

/** A stable colour from text, for artwork the browser may not read (no CORS) or no artwork at all. */
function moodFromText(text: string): string {
  let hash = 0;
  for (const ch of text) hash = (hash * 31 + (ch.codePointAt(0) ?? 0)) | 0;
  return `hsl(${Math.abs(hash) % 360} 55% 55%)`;
}

/** A picture with no colour to speak of: as --mood starts (tokens.css). */
const NEUTRAL = "#8a8a96";
const SIDE = 32;
const HUES = 24;

/**
 * The most telling colour of a picture's pixels: they vote for their hue by how strong and how light
 * they are, so a small bright sun wins over a large dull ground. The colour is that of the winning
 * hue's own pixels, never a blend of two hues.
 */
function telling(data: Uint8ClampedArray): string {
  const hues = Array.from({ length: HUES }, () => [0, 0, 0, 0] as [number, number, number, number]);
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b] = [data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0];
    const light = Math.max(r, g, b);
    const strength = light - Math.min(r, g, b);
    // Near black, or a grey, a white, a cream.
    if (light < 64 || strength < 28) continue;
    const sixth = light === r ? (g - b) / strength + 6 : light === g ? (b - r) / strength + 2 : (r - g) / strength + 4;
    const vote = ((strength / 255) * (light / 255)) ** 2;
    const hue = hues[Math.floor(((sixth % 6) / 6) * HUES)];
    if (!hue) continue;
    hue[0] += vote;
    hue[1] += vote * r;
    hue[2] += vote * g;
    hue[3] += vote * b;
  }
  // With both neighbours, or a hue on the edge between two loses to one that is not.
  const wide = hues.map((_, i) =>
    [0, 1, 2, 3].map((k) => [-1, 0, 1].reduce((sum, d) => sum + (hues.at((i + d) % HUES)?.[k] ?? 0), 0)),
  );
  const [votes = 0, r = 0, g = 0, b = 0] = wide.reduce((best, hue) => ((hue[0] ?? 0) > (best[0] ?? 0) ? hue : best));
  if (votes / (data.length / 4) < 0.0008) return NEUTRAL;
  return `rgb(${Math.round(r / votes)} ${Math.round(g / votes)} ${Math.round(b / votes)})`;
}

const cache = new Map<string, Promise<string | null>>();

/**
 * The colour of an artwork image, from a small canvas. Null when the image host does not allow
 * cross-origin reads (the canvas would be tainted) or the image fails to load.
 */
export function moodFromArtwork(url: string): Promise<string | null> {
  const known = cache.get(url);
  if (known) return known;
  const sampled = new Promise<string | null>((resolve) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.decoding = "async";
    image.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = SIDE;
        canvas.height = SIDE;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (!context) return resolve(null);
        context.drawImage(image, 0, 0, SIDE, SIDE);
        resolve(telling(context.getImageData(0, 0, SIDE, SIDE).data));
      } catch {
        resolve(null);
      }
    };
    image.onerror = () => resolve(null);
    image.src = url;
  });
  cache.set(url, sampled);
  return sampled;
}

/**
 * The colour of the glow behind a song: from the picture it shows (`src`), or from its words when there is
 * none to read. Until the new one is known the old one stays, so the glow makes one trip and never by way
 * of a colour that is in neither picture.
 */
export function useMood(track: Track | null, src: string | undefined): string {
  const [mood, setMood] = useState("transparent");
  const words = track ? `${track.title}${track.author}` : null;
  useEffect(() => {
    if (words === null) return setMood("transparent");
    if (!src) return setMood(moodFromText(words));
    let live = true;
    void moodFromArtwork(src).then((sampled) => {
      if (live) setMood(sampled ?? moodFromText(words));
    });
    return () => {
      live = false;
    };
  }, [src, words]);
  return mood;
}
