/** What is known of a song that is looked for (#220). Without Spotify credentials that is only its title. */
export interface SongFacts {
  title: string;
  artists?: string[];
  durationMs?: number;
}
type Found = { info: { title: string; author: string; duration?: number } };

/** Two uploads of one recording differ by less than this. */
const SAME_LENGTH_MS = 2_000;

const plain = (text: string) => text.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();

/**
 * The search result that is this song, or null: a song that only shares its name is worse than none.
 * Two of title, artist and length must agree, because one of them may differ for the same song (a name in
 * another script, a longer music video). The most that agree wins, then the search's own order.
 */
export function sameSong<T extends Found>(wanted: SongFacts, results: readonly T[]): T | null {
  const { artists = [], durationMs } = wanted;
  const onlyTitle = artists.length === 0 && durationMs === undefined;
  let best: T | null = null;
  let most = onlyTitle ? 0 : 1;
  for (const result of results) {
    const { title, author, duration } = result.info;
    const named = plain(`${author} ${title}`);
    const agree = [
      plain(title) === plain(wanted.title),
      artists.some((artist) => named.includes(plain(artist))),
      durationMs !== undefined && duration !== undefined && Math.abs(duration - durationMs) <= SAME_LENGTH_MS,
    ].filter(Boolean).length;
    if (agree <= most) continue;
    best = result;
    most = agree;
  }
  return best;
}
