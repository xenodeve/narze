import { describe, expect, test } from "bun:test";
import { FAKE_DISCORD_DOCKER_URL, signInEnv } from "../src/index";

const REAL = { DISCORD_CLIENT_ID: "bot-app", SUPABASE_AUTH_EXTERNAL_DISCORD_SECRET: "s" };
const FAKE = {
  SUPABASE_AUTH_EXTERNAL_DISCORD_CLIENT_ID: "narze-fake-client",
  SUPABASE_AUTH_EXTERNAL_DISCORD_SECRET: "narze-fake-secret",
  SUPABASE_AUTH_EXTERNAL_DISCORD_URL: FAKE_DISCORD_DOCKER_URL,
};

describe("which Discord Supabase Auth signs in with", () => {
  test("the secret alone turns real Discord on, for the Bot's own application", () => {
    expect(signInEnv(REAL)).toEqual({
      SUPABASE_AUTH_EXTERNAL_DISCORD_CLIENT_ID: "bot-app",
      SUPABASE_AUTH_EXTERNAL_DISCORD_SECRET: "s",
      SUPABASE_AUTH_EXTERNAL_DISCORD_URL: "https://discord.com",
    });
  });

  test("a separate sign-in application or address still wins", () => {
    const own = {
      SUPABASE_AUTH_EXTERNAL_DISCORD_CLIENT_ID: "other-app",
      SUPABASE_AUTH_EXTERNAL_DISCORD_URL: "https://discord.example",
    };
    expect(signInEnv({ ...REAL, ...own })).toMatchObject(own);
  });

  test("without a secret, or without any application, it is the fake Discord", () => {
    expect(signInEnv({ DISCORD_CLIENT_ID: "bot-app" })).toEqual(FAKE);
    expect(signInEnv({ ...REAL, SUPABASE_AUTH_EXTERNAL_DISCORD_SECRET: "" })).toEqual(FAKE);
    expect(signInEnv({ ...REAL, DISCORD_CLIENT_ID: "" })).toEqual(FAKE);
  });
});
