# Open Work Ledger — consolidated single source (2026-11-08)

> **Why this file exists:** open work scatters across GitHub issues, ADRs, plans, and DONE.md.
> Agents read issues but often miss the MD. This ledger consolidates **everything still open** —
> GitHub-tracked **and** MD-only — into one place, deduped, with a phased plan.
> **Read this file at session start (it is linked from AGENTS.md).** When you finish an item,
> update its row here AND its GitHub issue; when you discover new work, add a row here and
> (for anything non-trivial) file an issue so it doesn't vanish into MD again.

**Legend:** ✅ done, pending merge · 🟢 buildable now · 🟡 gated (needs merge / resource /
decision) · 🔴 **UNTRACKED** (MD-only, no GitHub issue — highest miss-risk)

---

## Track 1 — v7 rewrite

| Item | Status | Gate | Next action |
|---|---|---|---|
| v7 rewrite — PRD #97 (17 slices #98–#114, sub-issues of #97); plan `docs/superpowers/plans/2026-11-08-narze-v7-rewrite.md`. **#98 done** (PR #115), **#99 done** (PR #119), **#100 done** (PR #120), **#101 done** (PR #122), **#102 done** (PR #123), **#103 done** (PR #124), **#104 done** (PR #125), **#105 done** (PR #126), **#106 done** (PR #127), **#107 done** (PR #129), **#108 done** (PR #131), **#109 done** (PR #132), **#110 done** (PR #134), **#111 done** (PR #136), **#112 done** (PR #138), **#113 code done** (PR #139; AC5 manual Chrome check with Thai speech pending — needs the developer), **#114 done except AC4** (chore/114-hardening; e2e as a required check blocked by #116) | 🟢 | — | All 16 slices shipped. Open: #113 AC5 (developer), #114 AC4 (#116), #121 (real playback, needs a Discord token). Follow-ups: #140 (player JS 392.8 KB — parked `ready-for-human`: 180 KB needs deferring supabase-js and/or the canvases, measured on the issue), #141 (owner done in PR #144; membership needs the GuildMembers intent), #142 (items 1, 3 and 5 done: socket renewal at token exp, rate limits with `TRUSTED_PROXIES`, function search_path; open: Lavalink egress and Redis in production, both deployment items). Follow-ups: #128 (Library), #130 (history: session tracks as rows, play retry, multi-instance), #133 (done in its PR: Bot Redis reconnect, last-Developer lock-out, Admin redirect test; open: pub/sub events lost during a Redis outage, multi-instance revoke), #135 (admin II: shared Redis RPC with #101, session guild icon, embed mentions, guild overview fields, negative caching, supervisor deploy note), #137 (console: silencing a Discord session, Ctrl+C by hand, reconnect). Quick-add "top-played when empty" can now use Play History (#108) — not wired yet. Standalone Supabase settings read carried to #106. Manual real-playback check: #121 (needs a Discord token + test guild) |

| Local Redis in `docker-compose.yml` has no password — **bound to 127.0.0.1 in #114**; production still needs `requirepass`/ACLs and a private network | 🟢 local / 🟡 prod | #142 | Apply when deploying |
| Backend e2e `beforeAll` once timed out at ~5.4 s on the first full-suite run; not reproduced in 7 runs (mitigated with a 30 s hook timeout) | 🟡 | recurrence | If it recurs, time `createApp` vs `listen` |
| Time from adding a song to hearing it: the Bot searches first, then joining voice and loading from YouTube overlap; not measured yet (#201 covers pause and skip only) | 🔴 | — | Time each step on a real node, then file an issue for the slowest |
| Dashboard redesign — PRD #184, merged as #214; the checks by a person are in #200 | 🟡 | the developer agrees to the rollout | Roll out in the order in `DONE.md`, then the first 12 checks of #200 |
| Check the redesign on a real phone, with real voice and real Spotify (#200) | 🟡 | a person with the devices | Work through the list in #200 |
| A Spotify song could play another song with the same name (#220) | ✅ | merge, then a rollout that restarts the Bot | Add "จีบใหม่" by BENT KITTITAT on the running Bot |
| "Play all" and `/play` of a Spotify playlist need a Lavalink with its Spotify source on (#222) | 🟡 | the developer agrees to restart Lavalink | Turn the source on, then press "Play all" |
| A Spotify playlist could not be imported when Lavalink has no Spotify source (#221) | ✅ | merge, then a rollout that restarts the Backend | Import the reported playlist on the running Dashboard |
| Late answers from Discord and Redis (#211 part 2, #213) merged as #217 | 🟡 | a rollout that restarts the Bot | Try `/join` to another channel on a real server |
| A voice drop undoes pause and seek; Queue edits lost when a restore gives up (#216) | 🟢 | #213 | One test per fault, red first |
| The Dashboard build crashes on comments in `.env` with Node 21.7.1 (#215) | 🟢 | — | Find the comment that triggers it |
| Scrolling the Queue while dragging, and undo after remove, clear and shuffle (#212, 13 and 14; 1-12 are done) | 🟡 | the developer decides after using the new Queue | Ask once the rollout has been used for some days |

## Track 2 — repo operating layer

| Item | Status | Gate | Next action |
|---|---|---|---|
| **No-CI mode** — Actions cannot start (billing lock): a merged PR means "the author ran verify", not "CI passed"; CodeQL is unverified (#116) | 🟡 | developer fixes GitHub billing | Then re-run CI on `v7`, apply the ruleset, restore `verify`, the `workflow.md` mandate and the `pre-push` message, close #116 |
| Apply the `v7` ruleset + verify security settings | 🔴 | `v7` pushed (done) and `T4 verify` has run once — blocked by #116 | Run the commands under "Pending: apply after first push" in `docs/agents/workflow.md` |
| Thai mirror for `docs/agents/*` per the governance-doc convention (`<!-- lang:en/th -->`, full mirror) | 🔴 | — | Add the Thai side to `domain.md`, `issue-tracker.md`, `triage-labels.md`, `workflow.md` |

---

## Management Plan — phased execution order

**Phase 0 — Parity spec.** Done: `docs/research/v5-feature-inventory.md`.
**Phase 1 — Tracking.** Done: PRD #97 with 17 slice sub-issues.
**Phase 2 — Build.** #98 first (scaffold `apps/bot`, `apps/backend`, `apps/dashboard`, `packages/shared` and replace the placeholder root scripts), then #99 → #100 → #101 → #102; the rest parallelise per their Blocked-by.

**Gating summary:** #98 is the multiplier — every other slice builds on its contracts and test seams.
