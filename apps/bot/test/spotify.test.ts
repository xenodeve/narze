import { expect, test } from "bun:test";
import { createSpotify } from "../src/music/spotify";

function rig(track: unknown, credentials = { clientId: "id", clientSecret: "secret" }) {
  const asked: string[] = [];
  const spotify = createSpotify({
    ...credentials,
    fetch: (async (url: string) => {
      asked.push(url);
      if (url.endsWith("/api/token")) return Response.json({ access_token: "t", expires_in: 3600 });
      return track ? Response.json(track) : new Response(null, { status: 404 });
    }) as unknown as typeof fetch,
  });
  return { spotify, asked };
}

test("a track link says which song it is (#220)", async () => {
  const { spotify, asked } = rig({ name: "จีบใหม่", artists: [{ name: "BENT KITTITAT" }], duration_ms: 233_000 });
  for (const path of ["track/6Uo9", "intl-th/track/6Uo9?si=x"]) {
    expect(await spotify.track(`https://open.spotify.com/${path}`)).toEqual({
      title: "จีบใหม่",
      artists: ["BENT KITTITAT"],
      durationMs: 233_000,
    });
    expect(asked.at(-1)).toEndWith("/v1/tracks/6Uo9?market=TH");
  }
});

test("any other link, a track Spotify does not know, and no credentials answer null (#220)", async () => {
  const { spotify, asked } = rig(null);
  expect(await spotify.track("https://open.spotify.com/album/6Uo9")).toBeNull();
  expect(asked).toEqual([]);
  expect(await spotify.track("https://open.spotify.com/track/6Uo9")).toBeNull();
  const none = rig({ name: "x" }, { clientId: "", clientSecret: "" });
  expect(await none.spotify.track("https://open.spotify.com/track/6Uo9")).toBeNull();
  expect(none.asked).toEqual([]);
});
