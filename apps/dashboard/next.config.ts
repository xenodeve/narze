import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { NextConfig } from "next";

// The repo keeps one .env at its root, but Next reads env files only from this folder (#152). Load the
// root one so `bun run build` inlines NEXT_PUBLIC_* from wherever it is run. loadEnvFile never overrides
// a variable already set, so values given by the caller (e2e, the shell) win; no file, nothing to load.
const rootEnv = resolve(__dirname, "../../.env");
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);
// The browser uses the Backend's Supabase address unless it needs another one.
process.env.NEXT_PUBLIC_SUPABASE_URL ||= process.env.SUPABASE_URL ?? "";

// The pictures of the sign-in page and of songs without artwork are not in the repo (DESIGN.md §4). The
// build says whether all of them are here, so a page never asks for one that is not (#192).
const hasPictures = Array.from({ length: 16 }, (_, i) => `art-${String(i + 1).padStart(2, "0")}.jpg`).every((file) =>
  existsSync(resolve(__dirname, "public/art", file)),
);

const config: NextConfig = {
  env: { NARZE_ART: hasPictures ? "1" : "" },
  reactStrictMode: true,
  poweredByHeader: false,
  transpilePackages: ["@narze/shared"],
  // Liked songs had their own page under the Library; now the Library page is the Liked page (#185).
  redirects: async () => [{ source: "/library/liked", destination: "/library", permanent: false }],
};

export default config;
