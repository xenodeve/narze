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

/** The author of an upload is this artist, or names them among others ("A, B & C"). */
function isBy(author: string, artist: string): boolean {
  const names = plain(author).replace(/ - topic$/, "");
  return artist.trim() !== "" && [names, ...names.split(/ ?[,&] ?/)].includes(plain(artist));
}

const SCRIPTS = [
  /\p{Script=Latin}/u,
  /\p{Script=Thai}/u,
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
  /\p{Script=Hangul}/u,
];
/** The title without "(Remastered 2011)" or " - Live". */
const base = (title: string) =>
  plain(title)
    .replace(/ - .*$|[([].*$/g, "")
    .trim() || plain(title);

/** Whether two titles can name one song: one holds the other, or they are written in different scripts. */
function mayBeSame(a: string, b: string): boolean {
  if (plain(a).includes(base(b)) || plain(b).includes(base(a))) return true;
  return !SCRIPTS.some((script) => script.test(a) && script.test(b));
}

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
    // An artist has other songs of the same length.
    if (!mayBeSame(title, wanted.title)) continue;
    const agree = [
      plain(title) === plain(wanted.title),
      artists.some((artist) => isBy(author, artist)),
      durationMs !== undefined && duration !== undefined && Math.abs(duration - durationMs) <= SAME_LENGTH_MS,
    ].filter(Boolean).length;
    if (agree <= most) continue;
    best = result;
    most = agree;
  }
  return best;
}
