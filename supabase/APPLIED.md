# What is live on the PFMT Supabase project

Kept by the AI CEO. Update it the same day a run pack changes the live project.

| Item | Ran / deployed | Pack | sha1 (first 8) |
|---|---|---|---|
| migration 011_amounts_types_and_index.sql | 2026-12-10 | .claude/team/review/live-run-pack.md (step 2a) | c712a634 |
| migration 012_telegram_link_and_usage.sql | 2026-12-10 | live-run-pack.md (step 2b) | e3d4b8eb |
| function pfmt-telegram (v3): index.ts + parse.js | 2026-12-10 | live-run-pack.md (L-03) | 5e6bb75e / b3f52f8a |
| function pfmt-notify (v12): index.ts | 2026-12-10 | live-run-pack.md (L-03) | 09ed695e |
| functions/_shared | 2026-12-10 | (unchanged since 577797a) | 73effaa3 |

Not run on live yet (do not `supabase db push`): 010, 013, 014, 015, 016, 017, 018, 019.
Migrations 001–009 ran before this list was kept (see git history and handoff.md).
