import { afterEach, describe, expect, test } from "bun:test";
import { type FakeLavalink, startFakeLavalink } from "@narze/fake-lavalink";
import type { LavalinkManager, LavalinkNode } from "lavalink-client";
import { createLavalink } from "../src/lavalink";

let fake: FakeLavalink | undefined;
let lavalink: LavalinkManager | undefined;
afterEach(() => {
  // Left alone, the node tries again seconds later and its error lands in another file's test.
  for (const node of lavalink?.nodeManager.nodes.values() ?? []) node.destroy();
  fake?.stop();
});

const client = { id: "1100000000000000001", username: "narze-test" };
const lavalinkFor = (port: number, password: string) => {
  lavalink = createLavalink({ host: "127.0.0.1", port, password, sendToShard: () => {}, client });
  return lavalink;
};

describe("The Bot's Lavalink manager", () => {
  test("connects to a Lavalink node with the right password", async () => {
    fake = await startFakeLavalink({ password: "pw" });
    const manager = lavalinkFor(fake.port, "pw");
    const connected = new Promise<LavalinkNode>((resolve) => manager.nodeManager.on("connect", resolve));
    await manager.init(client);
    expect((await connected).info?.version.major).toBe(4);
  });

  test("a node that refuses the password reports an error instead of crashing the process (ADR-0004)", async () => {
    fake = await startFakeLavalink({ password: "pw" });
    const manager = lavalinkFor(fake.port, "wrong");
    const errors: Error[] = [];
    manager.nodeManager.on("error", (_node, error) => errors.push(error));
    await manager.init(client);
    await new Promise((r) => setTimeout(r, 300));
    expect(errors.length).toBeGreaterThan(0);
    expect(fake.sessionIds()).toEqual([]);
  });
});
