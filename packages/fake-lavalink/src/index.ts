/**
 * A Lavalink v4 node that speaks just enough of the protocol for lavalink-client to connect, search
 * a fixed catalog and start a track. Used by the Bot's tests so they never need a real node or real
 * audio: starting a track answers with the same WebSocket events a real node sends.
 */
import type { ServerWebSocket } from "bun";

export interface FakeCatalogTrack {
  title: string;
  author: string;
  uri: string;
  lengthMs: number;
  artworkUrl?: string | null;
  isrc?: string | null;
  sourceName?: string;
}

export interface FakeLavalinkOptions {
  password: string;
  /** 0 picks a free port. */
  port?: number;
  /** Tracks a search or URL can resolve to. */
  catalog?: FakeCatalogTrack[];
  /** Source managers the node reports in /v4/info (the Bot picks its search prefix from these). */
  sourceManagers?: string[];
  /** Playlist URLs: loading one answers `loadType: "playlist"` with these tracks (#104). */
  playlists?: Array<{ name: string; url: string; tracks: FakeCatalogTrack[] }>;
  /** How long /v4/info takes: a node that has only just started. */
  infoDelayMs?: number;
  /** The first answers of /v4/info are errors: a node on a loaded machine. `json` as Lavalink words one. */
  infoFailures?: Array<"empty" | "json">;
  /** By identifier: how many of its first loads fail, as a source that answers with an error (#220). */
  loadFailures?: Record<string, number>;
  /** Per Guild: the first PATCHes that name a track are refused with these statuses, one each. */
  refusals?: Record<string, number[]>;
}

interface LavalinkTrack {
  encoded: string;
  info: {
    identifier: string;
    isSeekable: boolean;
    author: string;
    length: number;
    isStream: boolean;
    position: number;
    title: string;
    uri: string;
    sourceName: string;
    artworkUrl: string | null;
    isrc: string | null;
  };
  pluginInfo: Record<string, unknown>;
  userData: Record<string, unknown>;
}

export interface FakePlayer {
  guildId: string;
  track: LavalinkTrack | null;
  volume: number;
  paused: boolean;
  position: number;
  /** Voice data the client forwarded (Discord's session/token/endpoint). */
  voice: Record<string, unknown>;
}

export interface FakeLavalink {
  port: number;
  /** Session ids issued to connected clients, oldest first. */
  sessionIds(): string[];
  /** The node's view of one Guild's player, as the last PATCH left it. */
  player(guildId: string): FakePlayer | undefined;
  /** Every /v4/loadtracks identifier asked for, oldest first. */
  searches(): string[];
  /** Ends the current track as a real node would (reason "finished"). */
  finishTrack(guildId: string): void;
  /** Ends the current track as one the node could not load (an exception, then reason "loadFailed"). */
  failTrack(guildId: string): void;
  /** Discord closed the voice websocket (a voice drop): the client gets a WebSocketClosedEvent (#103). */
  closeVoice(guildId: string, code: number, byRemote: boolean): void;
  stop(): void;
}

/** Like the real sources: a Spotify track's id (LavaSrc), a YouTube video id, else the URI. */
function identifierOf(uri: string): string {
  const spotify = /open\.spotify\.com\/track\/([A-Za-z0-9]+)/.exec(uri)?.[1];
  if (spotify) return spotify;
  const video = /[?&]v=([\w-]+)/.exec(uri)?.[1];
  return video ?? uri;
}

function toLavalinkTrack(t: FakeCatalogTrack): LavalinkTrack {
  const info = {
    identifier: identifierOf(t.uri),
    isSeekable: true,
    author: t.author,
    length: t.lengthMs,
    isStream: false,
    position: 0,
    title: t.title,
    uri: t.uri,
    sourceName: t.sourceName ?? "youtube",
    artworkUrl: t.artworkUrl ?? null,
    isrc: t.isrc ?? null,
  };
  return { encoded: Buffer.from(JSON.stringify(info)).toString("base64"), info, pluginInfo: {}, userData: {} };
}

/** Refuses as a real node does, in JSON: lavalink-client hands any but a 404 back like an answer. */
const refuse = (status: number, message: string) =>
  Response.json({ timestamp: Date.now(), status, message }, { status });

/** Null for a track this node did not encode; a real node refuses it with a 400. */
function decode(encoded: string): LavalinkTrack["info"] | null {
  try {
    return JSON.parse(Buffer.from(encoded, "base64").toString());
  } catch {
    return null;
  }
}

interface SocketData {
  sessionId: string;
}

export async function startFakeLavalink(options: FakeLavalinkOptions): Promise<FakeLavalink> {
  const sessions: string[] = [];
  const sockets = new Map<string, ServerWebSocket<SocketData>>();
  const players = new Map<string, FakePlayer>();
  const searches: string[] = [];
  const infoFailures = [...(options.infoFailures ?? [])];
  const refusals = structuredClone(options.refusals ?? {});
  const catalog = (options.catalog ?? []).map(toLavalinkTrack);
  const info = {
    version: { semver: "4.0.0-fake", major: 4, minor: 0, patch: 0, preRelease: "fake", build: null },
    buildTime: 0,
    git: { branch: "fake", commit: "fake", commitTime: 0 },
    jvm: "fake",
    lavaplayer: "fake",
    sourceManagers: options.sourceManagers ?? ["youtube", "http"],
    filters: [],
    plugins: [],
  };
  const authorized = (req: Request) => req.headers.get("authorization") === options.password;
  const send = (payload: unknown) => {
    for (const socket of sockets.values()) socket.send(JSON.stringify(payload));
  };

  const loadFailures = { ...options.loadFailures };
  function loadTracks(identifier: string) {
    searches.push(identifier);
    const left = loadFailures[identifier] ?? 0;
    if (left > 0) {
      loadFailures[identifier] = left - 1;
      return {
        loadType: "error",
        data: {
          // As LavaSrc on Lavalink 4.2: the reason is only in the stack trace.
          message: "Something went wrong",
          severity: "fault",
          cause: "FriendlyException: Something went wrong",
          causeStackTrace:
            "FriendlyException: Something went wrong\n\tat fake.Source\nCaused by: java.lang.IllegalStateException: Fake source answered 503\n\tat fake.Http\n",
        },
      };
    }
    const playlist = options.playlists?.find((p) => p.url === identifier);
    if (playlist) {
      return {
        loadType: "playlist",
        data: {
          info: { name: playlist.name, selectedTrack: -1 },
          pluginInfo: {},
          tracks: playlist.tracks.map(toLavalinkTrack),
        },
      };
    }
    if (/^https?:\/\//.test(identifier)) {
      const track = catalog.find((t) => t.info.uri === identifier);
      return track ? { loadType: "track", data: track } : { loadType: "empty", data: {} };
    }
    const query = identifier.replace(/^[a-z]+search:/, "").toLowerCase();
    const found = catalog.filter((t) => `${t.info.title} ${t.info.author}`.toLowerCase().includes(query));
    return found.length > 0 ? { loadType: "search", data: found } : { loadType: "empty", data: {} };
  }

  async function updatePlayer(guildId: string, req: Request): Promise<Response> {
    const body = (await req.json()) as Record<string, unknown>;
    const current: FakePlayer = players.get(guildId) ?? {
      guildId,
      track: null,
      volume: 100,
      paused: false,
      position: 0,
      voice: {},
    };
    const voice = body.voice as Record<string, unknown> | undefined;
    if (voice && ![voice.token, voice.endpoint, voice.sessionId].every((v) => typeof v === "string"))
      return refuse(400, "Could not read voice");
    if (typeof body.volume === "number") current.volume = body.volume;
    if (typeof body.paused === "boolean") current.paused = body.paused;
    if (typeof body.position === "number") current.position = body.position;
    if (voice) current.voice = voice;
    // `track.encoded: null` means stop; a missing `track` means "leave the track alone".
    const trackBody = body.track as { encoded?: string | null } | undefined;
    const requested = trackBody && "encoded" in trackBody ? trackBody.encoded : body.encodedTrack;
    const previous = current.track;
    if (typeof requested === "string") {
      // As the real node: a new track plays, unless the same request pauses it. Also when it is refused.
      current.paused = body.paused === true;
      const refusal = refusals[guildId]?.shift();
      if (refusal) return refuse(refusal, "Refused by the test");
      const decoded = decode(requested);
      if (!decoded) return refuse(400, "Bad track");
      current.track = { encoded: requested, info: decoded, pluginInfo: {}, userData: {} };
      current.position = typeof body.position === "number" ? body.position : 0;
      players.set(guildId, current);
      // A real node answers the PATCH first and then reports the start over the socket.
      queueMicrotask(() => {
        // A real node ends the replaced track before starting the new one.
        if (previous) send({ op: "event", type: "TrackEndEvent", guildId, track: previous, reason: "replaced" });
        send({ op: "event", type: "TrackStartEvent", guildId, track: current.track });
        send({
          op: "playerUpdate",
          guildId,
          state: { time: Date.now(), position: current.position, connected: true, ping: 0 },
        });
      });
    } else if (requested === null) {
      current.track = null;
      if (previous) {
        queueMicrotask(() => send({ op: "event", type: "TrackEndEvent", guildId, track: previous, reason: "stopped" }));
      }
    }
    players.set(guildId, current);
    return Response.json({
      ...current,
      state: { time: Date.now(), position: current.position, connected: true, ping: 0 },
      filters: {},
    });
  }

  function endTrack(guildId: string, reason: "finished" | "loadFailed"): void {
    const current = players.get(guildId);
    if (!current?.track) return;
    const track = current.track;
    current.track = null;
    send({ op: "event", type: "TrackEndEvent", guildId, track, reason });
  }

  const server = Bun.serve<SocketData, never>({
    port: options.port ?? 0,
    hostname: "127.0.0.1",
    async fetch(req, srv) {
      const { pathname, searchParams } = new URL(req.url);
      if (!authorized(req)) return new Response("Unauthorized", { status: 401 });
      if (pathname === "/v4/websocket") {
        const sessionId = crypto.randomUUID().replaceAll("-", "").slice(0, 16);
        return srv.upgrade(req, { data: { sessionId } }) ? undefined : new Response("Upgrade failed", { status: 400 });
      }
      if (pathname === "/v4/info") {
        if (options.infoDelayMs) await Bun.sleep(options.infoDelayMs);
        const failure = infoFailures.shift();
        if (failure === "json") return refuse(500, "Not ready");
        if (failure) return new Response(null, { status: 500 });
        return Response.json(info);
      }
      if (pathname === "/version") return new Response(info.version.semver);
      if (pathname === "/v4/loadtracks") return Response.json(loadTracks(searchParams.get("identifier") ?? ""));
      // A real node knows only the sessions it issued, and forgets one whose socket closed.
      const session = /^\/v4\/sessions\/([^/]+)/.exec(pathname)?.[1];
      if (session && !sockets.has(session)) return refuse(404, "Session not found");
      const player = pathname.match(/^\/v4\/sessions\/[^/]+\/players\/(\d+)$/);
      if (player?.[1] && req.method === "PATCH") return updatePlayer(player[1], req);
      if (player?.[1] && req.method === "DELETE") {
        players.delete(player[1]);
        return new Response(null, { status: 204 });
      }
      if (player?.[1] && req.method === "GET") return Response.json(players.get(player[1]) ?? null);
      if (/^\/v4\/sessions\/[^/]+\/players$/.test(pathname)) return Response.json([...players.values()]);
      if (/^\/v4\/sessions\/[^/]+$/.test(pathname) && req.method === "PATCH")
        return Response.json({ resuming: false, timeout: 60 });
      return new Response("Not found", { status: 404 });
    },
    websocket: {
      open(ws: ServerWebSocket<SocketData>) {
        sessions.push(ws.data.sessionId);
        sockets.set(ws.data.sessionId, ws);
        ws.send(JSON.stringify({ op: "ready", resumed: false, sessionId: ws.data.sessionId }));
      },
      close(ws: ServerWebSocket<SocketData>) {
        sockets.delete(ws.data.sessionId);
      },
      message() {},
    },
  });

  return {
    port: server.port ?? 0,
    sessionIds: () => [...sessions],
    player: (guildId) => players.get(guildId),
    searches: () => [...searches],
    finishTrack: (guildId) => endTrack(guildId, "finished"),
    failTrack: (guildId) => {
      const track = players.get(guildId)?.track;
      const exception = { message: "This video is not available", severity: "common", cause: "fake" };
      if (track) send({ op: "event", type: "TrackExceptionEvent", guildId, track, exception });
      endTrack(guildId, "loadFailed");
    },
    closeVoice: (guildId, code, byRemote) => {
      send({ op: "event", type: "WebSocketClosedEvent", guildId, code, reason: "fake voice drop", byRemote });
    },
    stop: () => server.stop(true),
  };
}
