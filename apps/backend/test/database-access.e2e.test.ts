import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { startFakeDiscord } from "@narze/fake-discord";
import {
  FAKE_DISCORD_PORT,
  type FakeSession,
  localSupabase,
  signInWithFakeDiscord,
} from "@narze/fake-discord/supabase-local";
import { createClient } from "@supabase/supabase-js";
import { SQL } from "bun";

/**
 * What the browser's key may do to everything in the `public` schema. Supabase grants every right on
 * a new table and function to both client roles, so a migration that forgets to revoke them opens it
 * to the internet: a new object fails here until it is on one of these lists.
 */
const READ_OWN_ROWS = ["likes", "playlist_tracks", "playlists", "user_guilds", "users"];
const CLOSED = [
  "admin_whitelist",
  "guild_settings",
  "guild_songs",
  "guild_songs_start",
  "listening_session_tracks",
  "listening_sessions",
  "play_history",
  "song_sharing",
  "admin_user_stats(text)",
  "backfill_session_tracks()",
  "guild_most_played(text,text[])",
  "guild_songs_page(text,integer,bigint,uuid)",
  "guild_top_played(text,integer)",
  "record_play(text,text,jsonb)",
  "replace_playlist_tracks(uuid,jsonb)",
  "replace_user_guilds(text,jsonb)",
  "search_sessions(text,text)",
];

interface Relation {
  name: string;
  kind: "table" | "view";
  rls: boolean;
  /** Its first column, for a filter that matches no row. */
  firstColumn: string;
}
interface Routine {
  signature: string;
  name: string;
  args: string[];
  /** The client roles that may run it. */
  open: string[];
}

const ann = { id: "372000000000000101", username: "ann209", globalName: "Ann" };
const ben = { id: "372000000000000102", username: "ben209", globalName: "Ben" };

const supabase = localSupabase();
const sql = new SQL(supabase.dbUrl, { max: 1 });
const admin = createClient(supabase.url, supabase.secretKey, { auth: { persistSession: false } });
const client = (session?: FakeSession) =>
  createClient(supabase.url, supabase.publishableKey, {
    auth: { persistSession: false },
    global: { headers: session ? { authorization: `Bearer ${session.access_token}` } : {} },
  });

let discord: Awaited<ReturnType<typeof startFakeDiscord>>;
let annSession: FakeSession;
let benSession: FakeSession;
let relations: Relation[];
let routines: Routine[];
/** The id of the one playlist each of them has. */
const playlists: Record<string, string> = {};

/** One row in every table a user may read, as the Backend writes them. */
async function seed(user: typeof ann, session: FakeSession): Promise<void> {
  const song = { title: "Idol", artist: "YOASOBI", duration_ms: 1000, uri: `https://x.test/${user.username}` };
  const rows: Array<[table: string, row: Record<string, unknown>]> = [
    ["users", { discord_id: user.id, auth_user_id: session.user.id, name: user.globalName }],
    ["user_guilds", { discord_id: user.id, guild_id: "372000000000000001", name: "Rights Club" }],
    ["playlists", { id: playlists[user.id], owner_id: user.id, name: "Mine" }],
    ["playlist_tracks", { playlist_id: playlists[user.id], position: 0, ...song }],
    ["likes", { discord_id: user.id, ...song }],
  ];
  for (const [table, row] of rows) {
    const { error } = await admin.from(table).insert(row);
    if (error) throw new Error(`${table}: ${error.message}`);
  }
}

beforeAll(async () => {
  relations = await sql`
    select c.relname as name, c.relrowsecurity as rls, a.attname as "firstColumn",
           case when c.relkind in ('v', 'm') then 'view' else 'table' end as kind
    from pg_class c left join pg_attribute a on a.attrelid = c.oid and a.attnum = 1
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'f', 'v', 'm')`;
  routines = await sql`
    select p.oid::regprocedure::text as signature, p.proname as name,
           coalesce(to_json(p.proargnames[1:p.pronargs]), '[]') as args,
           (select coalesce(json_agg(r), '[]') from unnest(array['anon', 'authenticated']) r
            where has_function_privilege(r, p.oid, 'execute')) as open
    from pg_proc p where p.pronamespace = 'public'::regnamespace`;
  discord = await startFakeDiscord({ port: FAKE_DISCORD_PORT, hostname: "0.0.0.0" });
  annSession = await signInWithFakeDiscord(supabase, ann, []);
  benSession = await signInWithFakeDiscord(supabase, ben, []);
  // Rows a run that crashed left behind.
  await admin.from("users").delete().in("discord_id", [ann.id, ben.id]);
  for (const [user, session] of [
    [ann, annSession],
    [ben, benSession],
  ] as const) {
    playlists[user.id] = crypto.randomUUID();
    await seed(user, session);
  }
}, 60_000);

afterAll(async () => {
  // Their rows go with them.
  for (const session of [annSession, benSession]) if (session) await admin.auth.admin.deleteUser(session.user.id);
  discord?.stop();
  await sql.close();
});

describe("what the browser's key may do in the database (#209)", () => {
  test("every table, view, sequence and function is on the list, with these rights and no other", async () => {
    // A right granted to PUBLIC (grantee 0) or on one column counts as well.
    const found: Array<{ object: string; rights: string[] }> = await sql`
      with objects as (
        select c.oid::regclass::text as object, c.relowner as owner,
               coalesce(c.relacl, acldefault(case c.relkind when 'S' then 's' else 'r' end::"char", c.relowner)) as acl
        from pg_class c
        where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'f', 'v', 'm', 'S')
        union all
        select a.attrelid::regclass::text, c.relowner, a.attacl
        from pg_attribute a join pg_class c on c.oid = a.attrelid
        where c.relnamespace = 'public'::regnamespace and a.attacl is not null
        union all
        select p.oid::regprocedure::text, p.proowner, coalesce(p.proacl, acldefault('f', p.proowner))
        from pg_proc p where p.pronamespace = 'public'::regnamespace
      )
      select o.object,
             coalesce(json_agg(distinct r.role || ' ' || lower(r.privilege) order by r.role || ' ' || lower(r.privilege))
               filter (where r.role is not null), '[]') as rights
      from objects o
      left join lateral (
        select case x.grantee when 0 then 'everyone' else x.grantee::regrole::text end as role,
               x.privilege_type as privilege
        from aclexplode(o.acl) x
        where x.grantee = 0 or x.grantee::regrole::text in ('anon', 'authenticated')
      ) r on true
      group by o.object`;
    expect(Object.fromEntries(found.map(({ object, rights }) => [object, rights]))).toEqual({
      ...Object.fromEntries(CLOSED.map((object) => [object, []])),
      ...Object.fromEntries(READ_OWN_ROWS.map((object) => [object, ["authenticated select"]])),
    });
  });

  test("every table has row level security on, so one wrong grant alone opens nothing", () => {
    expect(relations.filter((r) => r.kind === "table" && !r.rls).map((r) => r.name)).toEqual([]);
  });

  test("a visitor and a signed-in user are refused every write, every closed read and every function", async () => {
    const answers: string[] = [];
    const wanted: string[] = [];
    for (const [who, role, db] of [
      ["visitor", "anon", client()],
      ["user", "authenticated", client(annSession)],
    ] as const) {
      for (const { name, kind, firstColumn } of relations) {
        // None of these would change a row if it were allowed: this is the developer's database too.
        const tries = {
          select: db.from(name).select("*").limit(1),
          insert: db.from(name).insert({}),
          update: db
            .from(name)
            .update({ [firstColumn]: null })
            .is(firstColumn, null),
          delete: db.from(name).delete().is(firstColumn, null),
        };
        for (const [action, request] of Object.entries(tries)) {
          if (action === "select" && who === "user" && READ_OWN_ROWS.includes(name)) continue;
          // Postgres says that a joined view takes no writes before it looks at rights; the list has those.
          if (action !== "select" && kind === "view") continue;
          answers.push(`${who} ${action} ${name}: ${(await request).error?.message ?? "allowed"}`);
          wanted.push(`${who} ${action} ${name}: permission denied for ${kind} ${name}`);
        }
      }
      for (const { name, signature, args, open } of routines) {
        // One that is open would really run, whatever it does.
        const answer = open.includes(role)
          ? "allowed"
          : (await db.rpc(name, Object.fromEntries(args.map((arg) => [arg, null])))).error?.message;
        answers.push(`${who} call ${signature}: ${answer}`);
        wanted.push(`${who} call ${signature}: permission denied for function ${name}`);
      }
    }
    expect(answers).toEqual(wanted);
  }, 30_000);

  test("a signed-in user reads their own rows and nobody else's", async () => {
    const owned = {
      users: "discord_id",
      user_guilds: "discord_id",
      playlists: "owner_id",
      playlist_tracks: "playlist_id",
      likes: "discord_id",
    };
    expect(Object.keys(owned).sort()).toEqual(READ_OWN_ROWS);
    for (const [user, session] of [
      [ann, annSession],
      [ben, benSession],
    ] as const) {
      const read: Record<string, unknown> = {};
      for (const [table, column] of Object.entries(owned)) {
        const { data, error } = await client(session).from(table).select(column);
        read[table] = error?.message ?? (data as unknown as Array<Record<string, string>>).map((row) => row[column]);
      }
      expect(read).toEqual({
        users: [user.id],
        user_guilds: [user.id],
        playlists: [user.id],
        playlist_tracks: [playlists[user.id]],
        likes: [user.id],
      });
    }
  });
});
