/**
 * Which picture of a set of `count` stands in for a song without artwork (#192): always the same one
 * for the same address. The Bot shows YouTube links as YouTube Music and search does not, so both
 * forms count as one song.
 */
export function standInIndex(uri: string, count: number): number {
  let hash = 0;
  for (const ch of uri.replace("www.youtube.com", "music.youtube.com")) {
    hash = (hash * 31 + (ch.codePointAt(0) ?? 0)) | 0;
  }
  return Math.abs(hash) % count;
}
