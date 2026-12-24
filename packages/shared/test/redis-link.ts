import { connect, createServer, type Socket as TcpSocket } from "node:net";

/** A program's way to Redis, which a test can cut: the shared Redis itself keeps running (#209). */
export async function startRedisLink(redisUrl: string) {
  const target = new URL(redisUrl);
  const open = new Set<TcpSocket>();
  let up = true;
  const answers = new Set<TcpSocket>();
  const server = createServer((near) => {
    if (!up) return near.destroy();
    const far = connect(Number(target.port || 6379), target.hostname);
    for (const [from, to] of [
      [near, far],
      [far, near],
    ] as const) {
      open.add(from);
      from.on("error", () => from.destroy());
      from.on("close", () => {
        open.delete(from);
        to.destroy();
      });
      from.pipe(to);
    }
    answers.add(far);
    far.on("close", () => answers.delete(far));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  const url = new URL(redisUrl);
  url.hostname = "127.0.0.1";
  url.port = String(port);
  return {
    url: url.toString(),
    cut() {
      up = false;
      for (const socket of open) socket.destroy();
    },
    /** Redis still gets what is sent, but no answer comes back. */
    mute() {
      for (const socket of answers) socket.unpipe();
    },
    restore() {
      up = true;
    },
    stop: () => server.close(),
  };
}
