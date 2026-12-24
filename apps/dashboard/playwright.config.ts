import { fakeDiscordBrowser } from "@narze/fake-discord";
import { FAKE_DISCORD_PORT, localSupabase } from "@narze/fake-discord/supabase-local";
import { defineConfig, devices } from "@playwright/test";
import { BUN } from "./e2e/bun-bin";

const BACKEND_PORT = 4100;
const DASHBOARD_PORT = 3100;
// Keys come from the running Supabase local (bun run infra:up), never from the repo.
const supabase = localSupabase();

// Every e2e process (specs and the Backend under test) uses Redis database 1, so a run never leaves
// fake charts, guild sets or voice states where a dev Backend (database 0) would read them. Pub/sub
// is not per database: e2e events still reach a dev Backend's subscriber.
const E2E_REDIS_URL = process.env.E2E_REDIS_URL ?? "redis://127.0.0.1:6379/1";
process.env.REDIS_URL = E2E_REDIS_URL;

const chrome = {
  ...devices["Desktop Chrome"],
  // Each worker signs in as its own user.
  userAgent: `${devices["Desktop Chrome"].userAgent} ${fakeDiscordBrowser(process.env.TEST_PARALLEL_INDEX ?? "")}`,
};
// These start the Bot or answer for the only one there is, so they run after the others, one by one.
const ONE_BOT = /(bot-status|admin|admin-ii|full-chain)\.spec\.ts$/;

export default defineConfig({
  testDir: "./e2e",
  // Files run side by side, the tests of one file in turn. The servers, Redis and the database are
  // shared, so each file has its own guild and user ids.
  fullyParallel: false,
  workers: process.env.CI ? 2 : 4,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL: `http://localhost:${DASHBOARD_PORT}`,
    // No recording of every test only to throw it away when it passes: on a busy machine that alone made some run
    // out of time (#209). To look into a failure: `bun run e2e e2e/<file> --trace=retain-on-failure`.
    trace: process.env.CI ? "on-first-retry" : "off",
    launchOptions: {
      // Supabase Auth (in Docker) sends the browser to the fake Discord as host.docker.internal,
      // which this machine's firewall does not route back to itself; loopback reaches it.
      args: [
        "--host-resolver-rules=MAP host.docker.internal 127.0.0.1",
        // A page that a test answers itself (setArt) has no address, so Chrome would ask before letting it
        // reach the Backend on localhost.
        "--disable-features=LocalNetworkAccessChecks",
        // Headless Chrome draws WebGL on the CPU, about five cores for one Aurora; Windows can lend it the GPU.
        ...(process.platform === "win32" ? ["--enable-gpu", "--use-angle=d3d11", "--ignore-gpu-blocklist"] : []),
      ],
    },
  },
  projects: [
    { name: "chromium", testIgnore: ONE_BOT, use: chrome },
    { name: "one-bot", testMatch: ONE_BOT, use: chrome, workers: 1, dependencies: ["chromium"] },
  ],
  webServer: [
    {
      command: `${BUN} src/main.ts`,
      cwd: "../../packages/fake-discord",
      port: FAKE_DISCORD_PORT,
      env: { FAKE_DISCORD_PORT: String(FAKE_DISCORD_PORT) },
      reuseExistingServer: false,
    },
    {
      // Catalog search's outside world (#105): Fake Lavalink :4610 and a fake Spotify Web API :4611.
      command: `${BUN} e2e/fake-catalog.ts`,
      port: 4611,
      reuseExistingServer: false,
    },
    {
      // Run from the backend folder: Bun picks the tsconfig from the working directory, and the
      // backend's legacy-decorator settings (Nest) only apply when started there.
      command: `${BUN} src/main.ts`,
      cwd: "../backend",
      port: BACKEND_PORT,
      env: {
        BACKEND_PORT: String(BACKEND_PORT),
        REDIS_URL: E2E_REDIS_URL,
        DASHBOARD_ORIGIN: `http://localhost:${DASHBOARD_PORT}`,
        SUPABASE_URL: supabase.url,
        SUPABASE_SECRET_KEY: supabase.secretKey,
        DISCORD_API_URL: `http://127.0.0.1:${FAKE_DISCORD_PORT}/api/v10`,
        LAVALINK_HOST: "127.0.0.1",
        LAVALINK_PORT: "4610",
        LAVALINK_PASSWORD: "e2e",
        SPOTIFY_CLIENT_ID: "e2e",
        SPOTIFY_CLIENT_SECRET: "e2e",
        SPOTIFY_API_URL: "http://127.0.0.1:4611/v1",
        SPOTIFY_ACCOUNTS_URL: "http://127.0.0.1:4611",
        // The admin area (#110): these fake Discord users are Developers from the environment.
        NARZE_DEVELOPER_IDS: [10, 12, 13, 14, 15].map((n) => `4900000000000004${n}`).join(","),
        // Charts (#109) from the fake feed.
        CHARTS_URL: "http://127.0.0.1:4611/charts",
      },
      // Never reuse: in no-CI mode the T4 gate runs e2e locally, and a stale server on this port
      // would test old code (#116).
      reuseExistingServer: false,
    },
    {
      command: `${BUN} run build && ${BUN} run start -- -p ${DASHBOARD_PORT}`,
      port: DASHBOARD_PORT,
      env: {
        NEXT_PUBLIC_BACKEND_URL: `http://localhost:${BACKEND_PORT}`,
        NEXT_PUBLIC_SUPABASE_URL: supabase.url,
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: supabase.publishableKey,
      },
      timeout: 240_000,
      // Never reuse: in no-CI mode the T4 gate runs e2e locally, and a stale server on this port
      // would test old code (#116).
      reuseExistingServer: false,
    },
  ],
});
