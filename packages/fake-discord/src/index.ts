/**
 * Just enough of Discord's OAuth2 and REST API for Supabase Auth (GoTrue) and the Backend to sign a
 * user in and list their guilds, so the Playwright suite never needs real Discord credentials.
 * GoTrue calls /api/oauth2/* and /api/users/@me; the Backend calls /api/v10/users/@me[/guilds].
 */

/** The port Supabase Auth is configured to reach the fake Discord on (supabase/README.md). */
export const FAKE_DISCORD_PORT = 4599;
/**
 * The fake as Supabase Auth (in Docker) names it. A browser on the host cannot always reach that
 * name, so the Playwright config maps host.docker.internal to loopback.
 */
export const FAKE_DISCORD_DOCKER_URL = `http://host.docker.internal:${FAKE_DISCORD_PORT}`;

/**
 * The variables Supabase Auth's Discord provider reads (supabase/config.toml). A secret means real
 * Discord, with the Bot's own application unless another one is named; otherwise it is the fake one.
 */
export function signInEnv(env: Record<string, string | undefined>) {
  const id = env.SUPABASE_AUTH_EXTERNAL_DISCORD_CLIENT_ID || env.DISCORD_CLIENT_ID;
  const secret = env.SUPABASE_AUTH_EXTERNAL_DISCORD_SECRET;
  const real = id && secret;
  return {
    SUPABASE_AUTH_EXTERNAL_DISCORD_CLIENT_ID: real ? id : "narze-fake-client",
    SUPABASE_AUTH_EXTERNAL_DISCORD_SECRET: real ? secret : "narze-fake-secret",
    SUPABASE_AUTH_EXTERNAL_DISCORD_URL: real
      ? env.SUPABASE_AUTH_EXTERNAL_DISCORD_URL || "https://discord.com"
      : FAKE_DISCORD_DOCKER_URL,
  };
}

export interface FakeDiscordUser {
  id: string;
  username: string;
  globalName: string;
}

export interface FakeDiscordGuild {
  id: string;
  name: string;
  icon: string | null;
  owner: boolean;
}

export interface FakeDiscordOptions {
  /** 0 picks a free port. */
  port?: number;
  /** "0.0.0.0" when Supabase Auth runs in Docker and reaches this through host.docker.internal. */
  hostname?: string;
}

export interface FakeDiscord {
  port: number;
  stop(): void;
}

interface Account {
  user: FakeDiscordUser;
  guilds: FakeDiscordGuild[];
  /** Answer /users/@me/guilds with this status instead (e.g. 429), to test Discord failures. */
  guildsStatus?: number;
}

const DEFAULT_ACCOUNT: Account = {
  user: { id: "100000000000000001", username: "narze-tester", globalName: "Narze Tester" },
  guilds: [],
};

/**
 * One browser of several at once: named in its user agent (`fake-discord/2`), each signs in as the user
 * set for it, so test files can run side by side.
 */
export const fakeDiscordBrowser = (name: string) => `fake-discord/${name}`;
const browserOf = (userAgent: string | null) => userAgent?.match(/fake-discord\/(\w+)/)?.[1] ?? "";

/**
 * Sets the user (and guilds) the running fake's next authorization signs in as; in a Playwright worker,
 * only for that worker's browser.
 */
export async function setFakeDiscordUser(
  user: FakeDiscordUser,
  guilds: FakeDiscordGuild[],
  options: { guildsStatus?: number } = {},
): Promise<void> {
  await fetch(`http://127.0.0.1:${FAKE_DISCORD_PORT}/__fake/user`, {
    method: "POST",
    body: JSON.stringify({ user, guilds, ...options, browser: process.env.TEST_PARALLEL_INDEX }),
  });
}

export async function startFakeDiscord(options: FakeDiscordOptions = {}): Promise<FakeDiscord> {
  /** By browser; "" is any that has no name. */
  const next = new Map<string, Account>();
  const codes = new Map<string, Account>();
  const tokens = new Map<string, Account>();

  const account = (req: Request) => tokens.get(req.headers.get("authorization")?.replace(/^Bearer /, "") ?? "");

  const server = Bun.serve({
    port: options.port ?? 0,
    hostname: options.hostname ?? "127.0.0.1",
    async fetch(req) {
      const url = new URL(req.url);
      const path = url.pathname.replace(/^\/api\/v10\//, "/api/");

      // Control endpoint: the user (and guilds) the next authorization signs in as.
      if (path === "/__fake/user" && req.method === "POST") {
        const { browser = "", ...account } = (await req.json()) as Account & { browser?: string };
        next.set(browser, account);
        return new Response(null, { status: 204 });
      }
      if (path === "/api/oauth2/authorize") {
        const back = new URL(url.searchParams.get("redirect_uri") ?? "");
        const code = crypto.randomUUID();
        codes.set(code, next.get(browserOf(req.headers.get("user-agent"))) ?? DEFAULT_ACCOUNT);
        back.searchParams.set("code", code);
        back.searchParams.set("state", url.searchParams.get("state") ?? "");
        return Response.redirect(back.toString(), 302);
      }
      if (path === "/api/oauth2/token" && req.method === "POST") {
        const code = new URLSearchParams(await req.text()).get("code") ?? "";
        const owner = codes.get(code);
        if (!owner) return Response.json({ error: "invalid_grant" }, { status: 400 });
        codes.delete(code);
        const token = crypto.randomUUID();
        tokens.set(token, owner);
        return Response.json({
          access_token: token,
          token_type: "Bearer",
          expires_in: 604800,
          refresh_token: crypto.randomUUID(),
          scope: "identify email guilds",
        });
      }

      const signedIn = account(req);
      if (path === "/api/users/@me") {
        if (!signedIn) return Response.json({ message: "401: Unauthorized" }, { status: 401 });
        const { user } = signedIn;
        return Response.json({
          id: user.id,
          username: user.username,
          global_name: user.globalName,
          // GoTrue parses the discriminator as an integer; an empty one fails sign-in.
          discriminator: "0",
          avatar: null,
          // From the id, which is unique: Supabase links accounts that share an email.
          email: `${user.id}@example.test`,
          verified: true,
        });
      }
      if (path === "/api/users/@me/guilds") {
        if (!signedIn) return Response.json({ message: "401: Unauthorized" }, { status: 401 });
        if (signedIn.guildsStatus) return Response.json({ message: "fake failure" }, { status: signedIn.guildsStatus });
        return Response.json(signedIn.guilds);
      }
      return new Response("Not found", { status: 404 });
    },
  });

  return {
    port: server.port ?? 0,
    stop: () => server.stop(true),
  };
}
