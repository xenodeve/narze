import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

/** Windows refuses to replace a file somebody has open (a reader, a virus scanner): usually for milliseconds. */
async function replace(temp: string, path: string, tries = 6): Promise<void> {
  try {
    await rename(temp, path);
  } catch (error) {
    const busy = ["EPERM", "EACCES", "EBUSY"].includes((error as NodeJS.ErrnoException).code ?? "");
    if (!busy || tries <= 1) throw error;
    await Bun.sleep(50);
    await replace(temp, path, tries - 1);
  }
}

/** Writes JSON whole or not at all: a temp file, then a rename (Queue Snapshots, sessions file). */
export async function writeJsonAtomic(path: string, value: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temp = `${path}.${crypto.randomUUID()}.tmp`;
  try {
    await writeFile(temp, JSON.stringify(value));
    await replace(temp, path);
  } finally {
    await rm(temp, { force: true });
  }
}
