# Narze v7 — System-Impact Change & Tech-Debt Report

> Curated, report-level record of changes that **affect the running system** plus the
> **tech-debt register**. Audience: team / stakeholders / status reports. Append a dated
> section per significant batch (newest on top); keep entries terse + linkable. Write
> "not measured" / "N/A" honestly — never fabricate numbers.
>
> Entry skeleton (`t4-engineering-records` → `references/record-templates.md`):
>
> ```markdown
> ## <YYYY-MM-DD> — <Short change title> (<feature | bugfix/hotfix | refactor | security>) [— #<issue>]
>
> **Scope:** <area(s) + key files> · **Type:** <one line> · **Tests:** <N/N green (+M new); typecheck; E2E status>
> [**Severity:** <low/medium/high — bug/security only>]
>
> **What & where:** … **Why:** … **Before → After:** … **Performance Δ:** <measured, or "N/A">
> **Quality:** … **Validation:** <state "Not run: <X>" honestly> **Risk / rollback:** … **Links:** …
>
> ---
> ```

## 2026-12-23 — A Guild's played songs, for all of its members (feature) — #195, #196, #197

**Scope:** `supabase/migrations/20261223110000_guild_songs.sql`, `supabase/migrations/20261223120000_guild_most_played.sql`, `supabase/migrations/20261223130000_guild_top_played.sql`, `apps/backend/src/history/*`, `apps/backend/src/me/me.controller.ts`, `apps/bot/src/history/session-recorder.ts`, `apps/bot/src/main.ts`, Settings page · **Type:** new data shown to members, new per-user setting · **Tests:** written, not run (the redesign is tested once, at the end); typecheck and lint pass

**What & where:** `GET /api/guilds/:id/songs` (pages by cursor), `GET /api/guilds/:id/voice-most-played`, `GET`/`PUT /api/me/song-sharing`. **Why:** the empty Queue and the History timeline (#184). **Before → After:** a finished song was visible to its Listening Session's participants → to every member of the Guild, unless the voice channel was hidden or unknown; the person is left out when they turned sharing off. The server's top-played list (`GET /api/history/top?guildId=`) counted every play, hidden channels included → counts the same songs as the rest, so it starts again from the first migration's time. People in a voice channel that one role or person cannot see were listed with their most played song → left out. A song reached the database up to 5 minutes late → as it starts, which is one small save per song. **Performance Δ:** not measured.
**Quality:** the privacy rules are in the SQL view `guild_songs` and its three functions only. The Bot also publishes its voice channel list again when a channel or @everyone changes, so a channel made private leaves the list at once.

**Deploy order:** (1) apply the three migrations right after #194's, before the new Backend starts, which needs them. The first one records its own time in `guild_songs_start`: songs from before that moment are never shown; (2) deploy the Backend and the Bot as #194's steps say; (3) deploy the Dashboard last. This matters for play now too (#191): an older Bot or Backend does not know it and adds the song to the end of the queue, while the new Dashboard says it is playing. Until the new Bot runs, the most played songs of the people in voice stay empty, because an older Bot does not say which channels are hidden from a role.

**Validation:** Not run: the migrations, the tests, a live Bot. **Risk / rollback:** the older Backend and Bot work on the migrated database; the new column, tables, view and functions can stay unused. **Links:** #195, #196, #197, #184.

---

## 2026-12-23 — Each song of a Listening Session is its own row (refactor) — #194

**Scope:** `supabase/migrations/20261223100000_session_tracks.sql`, `apps/bot/src/history/*`, `apps/bot/src/voice-channels.ts`, `apps/backend/src/history/history-store.ts` · **Type:** storage change, nothing changes for users · **Tests:** unit, contract and Backend tests in the PR; E2E fixtures changed, E2E not run in this change's own worktree

**What & where:** new table `listening_session_tracks` (session, position, song, requester, `channel_visible`), server-only; `backfill_session_tracks()` copies the songs embedded in `listening_sessions.tracks`; `search_sessions()` replaces the search on the generated `search_text`. The Bot keeps and sends only the songs not saved yet, and its local file holds the same. **Why:** the session row was rewritten with its whole list at every save, so a 24/7 Guild wrote more with every song, and a Guild's recent songs could not be read cheaply (#130 item 1; prepares #195 and #197). **Before → After:** each save sends every song of the session → each save sends the songs since the last one. **Performance Δ:** a test pins one song per save over 5,000 starts; a search over 50 sessions of 20,000 songs each took about 1.3 s in the local database, which reads every song of the user's sessions.
**Quality:** `channel_visible` is stricter than the voice-channel picker: a channel one role or person is denied counts as hidden. It is unknown (NULL) for older songs, and never leaves the server.

**Deploy order:** (0) check that the server role can use the older table: `select p, has_table_privilege('service_role', 'public.listening_sessions', p) from unnest(array['select', 'insert', 'update']) p;` must say true three times (this migration grants its own table and functions; the older ones grant nothing and rely on the project's defaults); (1) apply the migration, which is additive, so the running Bot and Backend keep working; (2) deploy the new Backend; (3) stop the old Bot and start the new one, which reads the old local file and saves its songs; (4) run `select public.backfill_session_tracks();` once more, for sessions the old Bot wrote after step 1. Until step 4 the new Backend shows those without the songs added since. **On a shared local database:** once applied, `bun run infra:up` fails with "Remote migration versions not found in local migrations directory" in a checkout that does not have this migration file; bring the branch up to date. Do not follow the CLI's `migration repair` advice, or the migration is run again and fails on the table that exists.

**Validation:** the migration was rehearsed in a rolled-back transaction, then applied to the local database, which held no sessions; the grants were added after that and rehearsed the same way, without the default grants. The history tests of the Bot and Backend from before this change pass on the migrated database. Not run: a live Bot in an open and in a hidden channel; the hosted database. **Risk / rollback:** the old columns stay, so the old Bot and Backend can be started again, but they do not see songs saved by the new Bot, and the old Bot reads the new local file as empty: let the new Bot shut down cleanly first, so nothing is left unsaved. **Links:** #194, #130, #184.

---

## 2026-11-08 — No-CI mode: local verification replaces GitHub Actions (refactor) — #116

**Scope:** `.claude/t4.json`, `.githooks/pre-push`, `AGENTS.md`, `docs/agents/workflow.md`, `docs/OPEN-WORK-LEDGER.md` · **Type:** temporary change to how merges are verified · **Tests:** N/A (config + docs)

**What & where:** every Actions job fails at provisioning with "The job was not started because your account is locked due to a billing issue" (check-run annotations on PR #115; runs 42442848200, 42442848196, 42442848328). The T4 gate `verify` now runs `verify` + `e2e`; `pre-push` no longer claims CI re-checks a push; `AGENTS.md` defines the no-CI merge rules. **Why:** with no runner, CI provides none of its four properties (clean machine, unconditional run, CI-only suites, unforgeable result). **Before → After:** merge meant to be gated by required checks (never applied — `v7` was unpushed) → merge gated by the local T4 gate + a clean-worktree run + mandatory review. **Performance Δ:** N/A.
**Quality:** e2e runs before every agent merge instead of nowhere — vacuous until real suites land with PR #115; CodeQL stays unverified. **Validation:** Not run: a merge under the widened gate (the first will be PR #115). **Risk / rollback:** a human merging on the web is unguarded; rollback = restore `verify` to the fast suite once #116 closes. **Links:** #116, `t4-project-bootstrap` → ci-cd-layer.md "When CI cannot run at all".

---

## Tech-debt register

| Item | Area | Introduced | Tracking |
|---|---|---|---|
| Unused after #194: `listening_sessions.tracks` and `search_text`, `backfill_session_tracks()`, and the reader for local files from before #194 (`fromOldFile`). Remove once no old Bot runs and the backfill has been run again | Supabase, Bot | #194 | follow-up issue to be opened |
