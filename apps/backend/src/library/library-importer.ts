import { type ImportPreview, importLink, type PlaylistTrack } from "@narze/shared";
import { largestImage, type SpotifyApi } from "@narze/shared/spotify-api";
import type { LavalinkLoad, LavalinkTrackData } from "../search/search-service";

interface LoadedPlaylist {
  info?: { name?: string; author?: string | null };
  pluginInfo?: { author?: string; artworkUrl?: string | null };
  tracks?: LavalinkTrackData[];
}
interface SpotifyItem {
  added_at?: string | null;
  track?: {
    id?: string | null;
    name?: string;
    duration_ms?: number;
    artists?: Array<{ name: string }>;
    album?: { name?: string; images?: Image[] } | null;
  } | null;
}
type Image = { url: string; width?: number | null };
type Page = { items?: SpotifyItem[]; next?: string | null };

export class ImportRefused extends Error {}

/**
 * The import preview (#107, spec #50, #71): a Spotify or YouTube playlist as tracks, before it is
 * saved. Only those hosts are loaded (`importLink`). A Spotify playlist comes from the Spotify API,
 * because Lavalink may have no Spotify source (#221); Lavalink is asked when the API does not give
 * all of it: no credentials, a playlist Spotify does not give to apps, or a page that failed.
 */
export function createImporter({
  loadTracks,
  spotify,
}: {
  loadTracks: (identifier: string) => Promise<LavalinkLoad>;
  spotify: SpotifyApi;
}) {
  /** The whole playlist; null when the API does not know it, "partial" when it stopped halfway. */
  async function fromSpotify(link: string): Promise<ImportPreview | "partial" | null> {
    const id = /\/playlist\/([A-Za-z0-9]+)/.exec(new URL(link).pathname)?.[1];
    if (!id) return null;
    const fields =
      "name,images,owner(display_name),tracks(items(added_at,track(id,name,duration_ms,artists(name),album(name,images))),next)";
    const list = await spotify.get<{
      name?: string;
      images?: Image[];
      owner?: { display_name?: string };
      tracks?: Page;
    }>(`/playlists/${id}?fields=${fields}`);
    if (!list?.tracks) return null;
    const items = [...(list.tracks.items ?? [])];
    let next = list.tracks.next ?? null;
    for (let pages = 0; next && pages < 50; pages++) {
      const page: Page | null = await spotify.get<Page>(next);
      if (!page) return "partial";
      items.push(...(page.items ?? []));
      next = page.next ?? null;
    }
    // A file of the owner's own computer has no id, and nothing to play.
    const tracks = items.flatMap(({ track, added_at }): PlaylistTrack[] =>
      track?.id
        ? [
            {
              title: track.name ?? "",
              artist: track.artists?.[0]?.name || "Unknown Artist",
              duration: track.duration_ms ?? 0,
              thumbnail: largestImage(track.album?.images),
              uri: `https://open.spotify.com/track/${track.id}`,
              album: track.album?.name ?? null,
              addedAt: added_at ?? null,
            },
          ]
        : [],
    );
    return {
      platform: "spotify",
      playlist: {
        name: list.name || "Playlist",
        thumbnail: largestImage(list.images) ?? tracks[0]?.thumbnail ?? null,
        trackCount: tracks.length,
        owner: list.owner?.display_name || "Unknown",
      },
      tracks,
    };
  }

  return async (link: string): Promise<ImportPreview> => {
    const checked = importLink(link);
    if (!checked) throw new ImportRefused("only Spotify or YouTube playlist links can be imported");
    const { platform, href } = checked;
    const listed = platform === "spotify" ? await fromSpotify(href) : null;
    if (listed && listed !== "partial" && listed.tracks.length > 0) return listed;
    const load = await loadTracks(href);
    const data = load.data as LoadedPlaylist;
    const loaded = load.loadType === "playlist" ? (data.tracks ?? []).filter((t) => t.info.uri) : [];
    if (loaded.length === 0 && listed === "partial") throw new Error("Spotify gave only a part of the playlist");
    if (loaded.length === 0) throw new ImportRefused("not a playlist, or it is empty");
    const tracks: PlaylistTrack[] = loaded.map((t) => ({
      title: t.info.title ?? "",
      artist: t.info.author || "Unknown Artist",
      duration: t.info.length ?? 0,
      thumbnail: t.info.artworkUrl ?? null,
      uri: t.info.uri ?? "",
      album: null,
      addedAt: null,
    }));
    return {
      platform,
      playlist: {
        name: data.info?.name ?? "Playlist",
        thumbnail: data.pluginInfo?.artworkUrl ?? tracks[0]?.thumbnail ?? null,
        trackCount: tracks.length,
        owner: data.pluginInfo?.author ?? tracks[0]?.artist ?? "Unknown",
      },
      tracks,
    };
  };
}

export type Importer = ReturnType<typeof createImporter>;
