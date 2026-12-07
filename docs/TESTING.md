# Testing: MUST vs good-to-have

The tiers are listed in `tests/tiers.json` and run by `scripts/test.js`.

| Tier | What | When | Time |
|------|------|------|------|
| **MUST unit** | 19 files that guard shared-plan data, GUS writes, security/validation, app and planner loading (see `tests/tiers.json`) | Every commit (git `pre-commit` hook) and every deploy. Must be 100% green. | ~2 s |
| **Changed-file tests** | Good-to-have unit files that load a backend/public module you changed, or that you edited | Same run as MUST, automatically. A new failure blocks; a failure already in `tests/known-failures.txt` does not. | +0-2 s |
| **MUST browser** | `tests/browser_must_planner.py`: Hub + planner load with no errors, an epic edit is saved and sent to GUS within 2 s, an epic save that could not reach GUS is sent after the tab reloads, a teammate's edit arrives, Pull/auto-pull respects Cancel, user-set epic/workstream order is kept, BTL epic rows are amber and ABL green (following the switch), Group by Outcome starts collapsed, Collapse all folds the groups again, expanded groups/epics stay open, no empty space after the last grid row, epic view Prev/Next walks outcome by outcome | Every deploy (`scripts/deploy.py` runs it), and before committing UI changes | ~20 s `tests/browser_goto_window.py` (r113): on a 150-epic plan, where the grid keeps only on-screen rows in the page, Go to row still reaches a far row, highlights it and focuses its field. |
| **Good-to-have** | Every other unit test and `tests/browser_*.py` flow (AI text, decks, Slack, monthly review, layout and styling) | Before marking a build LIVE/GOLDEN, or when that feature changes | minutes |

Executive Slides changes: run `python3 tests/browser_exec_slides.py` (fixture, synthetic evidence): GUS bar per page, no metrics/table, Generate auto-saves, widescreen template slides, shrink-to-fit, edit persistence, the .pptx package (parts parse, relationships resolve, 16:9 size, headers/text), Present reset, and V2:
- the format picker and the notes box;
- the slide kinds and the flagship;
- the notes-only issue slide;
- card fit;
- edit persistence;
- the standalone HTML download;
- the AI path with a mocked AI (priorities back in plan order with the plan epic names, a card about another epic dropped, a misranked flagship falls back to the plan-order draft, ungrounded stats and issue text dropped);
- shrink-to-fit in the exported HTML;
- the V1/V2 decks kept apart;
- a save that fails after a re-render leaves the page usable (busy lock released);
- every V2 slide (title included) shows the small AI usage and cost line (`.x2-use`, starts with "AI: ") and the deck carries numeric `usage.calls`. Figures are estimates (tokens ≈ characters/4, assumed Sonnet-class rates), not billing data.

`XS_KEEP_PPTX=<path>` keeps the generated file. `XS_KEEP_SHOTS=<dir>` saves V2 slide screenshots, and `XS_KEEP_HTML=<path>` saves the V2 HTML export.

## Commands

```bash
node scripts/test.js                # MUST + changed-file tests (npm test)
node scripts/test.js browser        # MUST browser flow on its own fixture server (npm run test:browser)
node scripts/test.js full           # every unit test; fails only on NEW failures (npm run test:full)
node scripts/test.js full --update-known   # after fixing or accepting failures, rewrite tests/known-failures.txt
```

The hooks live in `.githooks/` (enable once per clone: `git config core.hooksPath .githooks`).
`git commit --no-verify` and `SKIP_MUST_TESTS=1 python3 scripts/deploy.py` skip the gate; if you use either, say so in the release notes.

## Rules

- A MUST test is never added to `known-failures.txt`. Fix the code or the test.
- Promote a test to MUST only when its failure would lose or corrupt data, write wrong values to GUS, open a security hole, or stop the app from loading.
- Every test runs on fixtures: passing tests are **fixture verification**, not production verification.
- `known-failures.txt` lists good-to-have tests that are stale (they test UI or text that has since changed on purpose) or need a product decision. Shrink it whenever you touch those features.

## Agent tool layer (production, read-only)

`node scripts/riq.js teams | plan <team> | hygiene <team>|--all` is the read-only tool layer behind the `releaseiq-ask` and `releaseiq-hygiene` skills. It reads production GUS through your `sf` session with the same read-only adapter (`scripts/lib/gus-readonly.js`). Hygiene findings carry evidence (dashboard and GUS values), GUS links and a proposal; nothing is applied. `tests/riq.test.js` (MUST) checks that every write path throws without sending anything, that the session never goes to another host, that ids are validated before SOQL, and the hygiene rules on a fixture. This is production observation, not a test tier: output has names and stays in the terminal or `.local/riq/`.

`onboard`, `evidence`, `capacity`, `digest` and `readout` (scripts/lib/riq-more.js) and the scheduler `scripts/riq-schedule.js` are covered by `tests/riq-more.test.js` (MUST): every query is a SELECT on a fake GUS that throws on writes, team names cannot inject SOQL, capacity is in days and does not change the plan, Completed and Not Started epics need no monthly update, and each scheduled job runs once per period. Running them against production is observation, not a test.

## Order baseline (production, read-only)

`node scripts/order-baseline.js capture` saves every team's epic/workstream order to `.local/order-baseline/` (private). `node scripts/order-baseline.js compare` reports what moved since then. It uses your `sf` CLI session (org `GusProduction` or `$GUS_ORG`). Only queries and GETs are allowed, and any write throws. This is production observation, not a test tier.

Daily: launchd job `com.bkasiraju.cfs-order-snapshot-daily` (7:00 AM, or at the next login or load if the Mac was off) runs `node scripts/order-baseline.js daily --catchup`. It commits `order-snapshots/YYYY-MM-DD.json` to main and master (`[skip ci]`) through a separate clone in `.local/order-snapshot-git`. The repo is public, so that file carries only ranks and ReleaseIQ/GUS record IDs, no names. The full snapshot with names stays in `.local/order-baseline/`. Log: `~/Library/Logs/cfs-order-snapshot.log`. Because main gets a commit each day, run `git pull --rebase` before pushing.

Known gap (r102): the Pull dialog's per-row Dashboard/GUS toggle and Result column have no browser test (the fixture has no linked workstreams).
