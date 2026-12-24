import { describe, expect, test } from "bun:test";
import { type SessionEvent, SessionEventSchema } from "@narze/shared";
import { createSessionRecorder, type SessionPlay, type SessionRecord } from "../src/history/session-recorder";

const G = "939000000000000001";
const uma = { id: "100000000000000001", name: "Uma", avatarUrl: null };
const val = { id: "100000000000000002", name: "Val", avatarUrl: "https://cdn.test/v.png" };
const remote = { id: "100000000000000003", name: "Rio", avatarUrl: null };

function rig(saved: SessionRecord[] = []) {
  let clock = 1_000;
  const timers: Array<{ at: number; run: () => void }> = [];
  const store = {
    saves: [] as SessionRecord[],
    closed: [] as Array<{ at: number; guildIds: readonly string[] }>,
    fail: false,
    async save(session: SessionRecord) {
      if (store.fail) throw new Error("supabase down");
      store.saves.push(structuredClone(session));
    },
    async closeActive(at: number, guildIds: readonly string[]) {
      store.closed.push({ at, guildIds });
    },
  };
  const file = {
    written: structuredClone(saved),
    async read() {
      return file.written;
    },
    async write(sessions: SessionRecord[]) {
      file.written = structuredClone(sessions);
    },
  };
  const events: Array<{ type: string; session: SessionEvent }> = [];
  const recorder = createSessionRecorder({
    store,
    file,
    publish: (type, session) => events.push({ type, session: structuredClone(session) }),
    now: () => clock,
    setTimer: (run, ms) => {
      timers.push({ at: clock + ms, run });
      return timers.length;
    },
  });
  return {
    recorder,
    store,
    file,
    events,
    advance(ms: number) {
      clock += ms;
      const due = timers.filter((t) => t.at <= clock);
      timers.splice(0, timers.length, ...timers.filter((t) => t.at > clock));
      for (const t of due) t.run();
    },
    timers,
  };
}

/** The songs of each save, by position and title. */
const sent = (saves: SessionRecord[]) => saves.map((s) => s.pending.map((t) => `${t.seq} ${t.title}`));

/** A session an earlier Bot process left active. */
const left: SessionRecord = {
  id: `${G}-500`,
  guildId: G,
  guildName: "Club",
  channelId: null,
  startTime: 500,
  endTime: null,
  isActive: true,
  trackCount: 0,
  track: null,
  pending: [],
  participants: [{ ...uma, joinedAt: 500 }],
};

/** Lets a timer-started flush (several awaits deep) finish. */
const settle = () => Bun.sleep(5);

const play = (title: string, requester = uma, members = [uma, val]): SessionPlay => ({
  guildName: "Club",
  channelId: "939000000000000093",
  channelVisible: true,
  members,
  track: { title, author: "YOASOBI", uri: `https://x.test/${title}`, thumbnail: null, durationMs: 1000, requester },
});

describe("a Listening Session (#108, spec #31)", () => {
  test("starts on the first track, saved at once so the grid shows it; participants are the room plus a remote requester", async () => {
    const { recorder, store, events } = rig();
    await recorder.trackStarted(G, play("Idol"));
    expect(store.saves).toHaveLength(1);
    await recorder.trackStarted(G, play("Lemon", remote));
    const [session] = store.saves;
    expect(session).toMatchObject({ guildId: G, isActive: true, endTime: null, startTime: 1_000 });
    expect(session?.id).toBe(`${G}-1000`);
    const last = events.at(-1)?.session;
    expect(last?.trackCount).toBe(2);
    expect(last?.track).toMatchObject({ title: "Lemon", requester: { id: remote.id } });
    expect(last?.participants.map((p) => p.id)).toEqual([uma.id, val.id, remote.id]);
    expect(events.every((e) => e.type === "session:update")).toBe(true);
  });

  test("a participant keeps the time they were first seen; nobody is added twice", async () => {
    const { recorder, events, advance } = rig();
    await recorder.trackStarted(G, play("Idol", uma, [uma]));
    advance(500);
    await recorder.trackStarted(G, play("Lemon", uma, [uma, val]));
    const participants = events.at(-1)?.session.participants ?? [];
    expect(participants).toEqual([
      { ...uma, joinedAt: 1_000 },
      { ...val, joinedAt: 1_500 },
    ]);
  });

  test("every song is saved as it starts, so a Guild's recent songs are current (#195)", async () => {
    const { recorder, store, timers } = rig();
    await recorder.trackStarted(G, play("Idol"));
    await recorder.trackStarted(G, play("Lemon"));
    await recorder.trackStarted(G, play("Yoru"));
    expect(sent(store.saves)).toEqual([["0 Idol"], ["1 Lemon"], ["2 Yoru"]]);
    expect(store.saves.at(-1)?.trackCount).toBe(3);
    // Nothing is left for later.
    expect(timers).toEqual([]);
  });

  test("a later song is announced without waiting for the database; a new session is in it first (#195)", async () => {
    const { recorder, store, events } = rig();
    const gates: Array<() => void> = [];
    store.save = () => new Promise<void>((resolve) => gates.push(resolve));
    const first = recorder.trackStarted(G, play("Idol"));
    await settle();
    expect(events).toEqual([]);
    gates[0]?.();
    await first;
    expect(events.map((e) => e.session.track?.title)).toEqual(["Idol"]);
    void recorder.trackStarted(G, play("Lemon"));
    await settle();
    expect(gates).toHaveLength(2);
    expect(events.map((e) => e.session.track?.title)).toEqual(["Idol", "Lemon"]);
  });

  test("what could not be saved is tried again within 5 minutes of the first failure, not reset by later ones", async () => {
    const { recorder, store, advance } = rig();
    store.fail = true;
    await recorder.trackStarted(G, play("Idol"));
    advance(4 * 60_000);
    await recorder.trackStarted(G, play("Lemon"));
    expect(store.saves).toHaveLength(0);
    store.fail = false;
    advance(60_000);
    await settle();
    expect(sent(store.saves)).toEqual([["0 Idol", "1 Lemon"]]);
  });

  test("the local file holds the songs not saved yet, so a crash loses nothing", async () => {
    const { recorder, store, file } = rig();
    await recorder.trackStarted(G, play("Idol"));
    store.fail = true;
    await recorder.trackStarted(G, play("Lemon"));
    expect(file.written[0]?.trackCount).toBe(2);
    expect(sent(file.written)).toEqual([["1 Lemon"]]);
  });

  test("the Bot leaving voice ends it: saved at once, sent as session:end, and the next track starts a new one", async () => {
    const { recorder, store, events, advance } = rig();
    await recorder.trackStarted(G, play("Idol"));
    advance(10_000);
    await recorder.ended(G);
    expect(store.saves.at(-1)).toMatchObject({ isActive: false, endTime: 11_000 });
    expect(events.at(-1)?.type).toBe("session:end");
    await recorder.ended(G);
    expect(events.filter((e) => e.type === "session:end")).toHaveLength(1);
    await recorder.trackStarted(G, play("Lemon"));
    expect(events.at(-1)?.session.id).toBe(`${G}-11000`);
  });

  test("a failed save is kept and retried by the next write, never dropped", async () => {
    const { recorder, store, advance } = rig();
    store.fail = true;
    await recorder.trackStarted(G, play("Idol"));
    advance(5 * 60_000);
    await settle();
    expect(store.saves).toHaveLength(0);
    store.fail = false;
    await recorder.flush();
    expect(sent(store.saves)).toEqual([["0 Idol"]]);
  });
});

describe("each song is saved once (#194)", () => {
  test("a save sends only the songs that start since the last one, however long the session", async () => {
    const { recorder, store, file } = rig();
    for (let i = 0; i < 5_000; i++) await recorder.trackStarted(G, play(`t${i}`));
    expect(store.saves).toHaveLength(5_000);
    expect(store.saves.every((s, i) => s.pending.length === 1 && s.pending[0]?.seq === i)).toBe(true);
    expect(store.saves.at(-1)?.trackCount).toBe(5_000);
    expect(sent(file.written)).toEqual([[]]);
  }, 30_000);

  test("a song that starts while a save is on its way goes with the next save", async () => {
    const { recorder, store, file } = rig();
    const save = store.save;
    let release = () => {};
    store.save = async (s) => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      await save(s);
    };
    const first = recorder.trackStarted(G, play("Idol"));
    await settle();
    const second = recorder.trackStarted(G, play("Lemon"));
    await settle();
    expect(sent(file.written)).toEqual([["0 Idol", "1 Lemon"]]);
    release();
    await first;
    await settle();
    expect(sent(file.written)).toEqual([["1 Lemon"]]);
    release();
    await second;
    expect(sent(store.saves)).toEqual([["0 Idol"], ["1 Lemon"]]);
    expect(sent(file.written)).toEqual([[]]);
  });

  test("songs from while the database was down are saved when it is back, once each, in order", async () => {
    const { recorder, store, file } = rig();
    store.fail = true;
    for (const title of ["Idol", "Lemon", "Yoru"]) await recorder.trackStarted(G, play(title));
    expect(sent(file.written)).toEqual([["0 Idol", "1 Lemon", "2 Yoru"]]);
    store.fail = false;
    await recorder.flush();
    await recorder.ended(G);
    expect(sent(store.saves)).toEqual([["0 Idol", "1 Lemon", "2 Yoru"], []]);
  });

  test("songs a Bot stopped during an outage had not saved are saved by the next one", async () => {
    const before = rig();
    before.store.fail = true;
    await before.recorder.trackStarted(G, play("Idol"));
    await before.recorder.trackStarted(G, { ...play("Lemon"), channelVisible: false });
    const after = rig(before.file.written);
    await after.recorder.restore([G]);
    expect(after.store.saves).toHaveLength(1);
    expect(after.store.saves[0]?.pending.map((t) => [t.seq, t.title, t.channelVisible])).toEqual([
      [0, "Idol", true],
      [1, "Lemon", false],
    ]);
    expect(after.file.written).toEqual([]);
  });

  test("a Bot that dies during a new session's first save leaves its song in the file, for the next one", async () => {
    const before = rig();
    // The session's row got through and its song did not: the save never answers.
    before.store.save = () => new Promise(() => {});
    void before.recorder.trackStarted(G, play("Idol"));
    await settle();
    expect(sent(before.file.written)).toEqual([["0 Idol"]]);
    const after = rig(before.file.written);
    await after.recorder.restore([G]);
    expect(sent(after.store.saves)).toEqual([["0 Idol"]]);
  });

  test("a Bot that dies while saving an ended session leaves its end in the file, and the next one announces it", async () => {
    const { recorder, store, file, advance } = rig();
    await recorder.trackStarted(G, play("Idol"));
    advance(10_000);
    store.save = () => new Promise(() => {});
    void recorder.ended(G);
    await settle();
    expect(file.written).toMatchObject([{ isActive: false, endTime: 11_000 }]);
    const after = rig(file.written);
    await after.recorder.restore([G]);
    expect(after.events).toMatchObject([{ type: "session:end", session: { isActive: false, endTime: 11_000 } }]);
  });

  test("an event carries what the Dashboard is allowed to know: no unsaved list, no channel visibility", async () => {
    const { recorder, events } = rig();
    await recorder.trackStarted(G, play("Idol"));
    await recorder.ended(G);
    const restarted = rig([left]);
    await restarted.recorder.restore([G]);
    expect(events.map((e) => e.type)).toEqual(["session:update", "session:end"]);
    for (const { session } of [...events, ...restarted.events]) {
      expect(session).toEqual(SessionEventSchema.strict().parse(session));
      expect(Object.keys(session.track ?? {})).not.toContain("channelVisible");
      expect(Object.keys(session.track ?? {})).not.toContain("seq");
    }
  });
});

describe("restart (#108, AC1)", () => {
  test("sessions left active end with the restart time, are saved, and the table's own leftovers are closed too", async () => {
    const { recorder, store, file } = rig([left]);
    await recorder.restore([G]);
    expect(store.saves).toEqual([{ ...left, isActive: false, endTime: 1_000 }]);
    expect(store.closed).toEqual([{ at: 1_000, guildIds: [G] }]);
    expect(file.written).toEqual([]);
  });
});

describe("review fixes (#108)", () => {
  test("saves of one session land in order: a late start can never reopen an ended session", async () => {
    const { recorder, store } = rig();
    const gates: Array<() => void> = [];
    const realSave = store.save;
    store.save = async (s) => {
      await new Promise<void>((resolve) => gates.push(resolve));
      await realSave(s);
    };
    const started = recorder.trackStarted(G, play("Idol"));
    await settle();
    const ended = recorder.ended(G);
    await settle();
    // Release the end's write first: it must still wait for the start's.
    gates[1]?.();
    gates[0]?.();
    await settle();
    gates[1]?.();
    await Promise.all([started, ended]);
    expect(store.saves.at(-1)).toMatchObject({ isActive: false });
    expect(sent(store.saves)).toEqual([["0 Idol"], []]);
  });

  test("sessions a restart closes are announced as ended", async () => {
    const { recorder, events } = rig([left]);
    await recorder.restore([G]);
    const { pending: _, ...event } = left;
    expect(events).toEqual([{ type: "session:end", session: { ...event, isActive: false, endTime: 1_000 } }]);
  });
});

test("a recovered track is never a second play: not in the open session, nor in the one a Bot restart starts (#108 review, #212)", async () => {
  const { recorder, events, store } = rig();
  await recorder.trackStarted(G, play("Idol"));
  await recorder.trackStarted(G, play("Idol"), true);
  expect(events.at(-1)?.session.trackCount).toBe(1);
  await recorder.ended(G);
  await recorder.trackStarted(G, play("Lemon"), true);
  // Live again with who listens, but Lemon is in the session the restart closed.
  expect(events.at(-1)?.session).toMatchObject({ isActive: true, trackCount: 0, track: null });
  expect(events.at(-1)?.session.participants).not.toEqual([]);
  expect(store.saves.at(-1)?.pending).toEqual([]);
  await recorder.trackStarted(G, play("Gurenge"));
  expect(events.at(-1)?.session).toMatchObject({ trackCount: 1, track: { title: "Gurenge" } });
  expect(store.saves.at(-1)?.pending.map((t) => [t.seq, t.title])).toEqual([[0, "Gurenge"]]);
});
