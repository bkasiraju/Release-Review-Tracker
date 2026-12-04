# ReleaseIQ

## Live build (4 December 2026)
Current golden live build: **2.0.0-LIVE** (9.0.0-GA r101), tags `v2.0.0-LIVE` / `GOLDEN-LIVE-BUILD-2.0.0`, manifest releases/2.0.0-LIVE/build.json. Fold further changes into 2.0.0-LIVE with a revision bump. 1.1.2-LIVE is frozen at r93 (commit bcd084e, tag GOLDEN-LIVE-BUILD-1.1.2) as the previous build.

The user designated **9.0.0-GA** (30 November 2026) as the current **GOLDEN BUILD** and rollback baseline (tags `v9.0.0-GA`, `GOLDEN-BUILD-9.0.0-GA`, `releases/9.0.0-GA/`). **Further changes are folded into 9.0.0-GA only** (no new version numbers; each fold bumps the revision in `GOLDEN_BUILD.json` and refreshes `releases/9.0.0-GA/`, keeping the first snapshot as `9.0.0-GA-original`). **8.0.0-GA** (frozen at r211, tag `GOLDEN-BUILD-8.0.0-GA-r211`) is the previous golden, retained immutable. Earlier: the user designated **8.0.0-GA** (22 November 2026) as the current **GOLDEN BUILD** and rollback baseline (tags `v8.0.0-GA`, `GOLDEN-BUILD-8.0.0-GA`, `releases/8.0.0-GA/`). **Further changes are folded into 8.0.0-GA only** (no new version numbers; each fold bumps the revision in `GOLDEN_BUILD.json` and refreshes `releases/8.0.0-GA/`, keeping the first snapshot as `8.0.0-GA-original`). **7.0.0-GA** is the previous golden, retained immutable. Earlier note: the user designated **7.0.0-GA** (19 November 2026) as the current **GOLDEN BUILD**, the best working version and rollback baseline (tags `v7.0.0-GA`, `GOLDEN-BUILD-7.0.0-GA`, `releases/7.0.0-GA/`, immutable; new work goes in new versions). The SMART Goal change was folded into it at the user's request (revision r2); the first snapshot is `releases/7.0.0-GA-original/`, tag `GOLDEN-BUILD-7.0.0-GA-original`); **6.0.0-GA** is the previous golden, retained immutable. Earlier note: the user designated **6.0.0-GA** (15 November 2026) as the current **GOLDEN BUILD** (tags `v6.0.0-GA`, `GOLDEN-BUILD-6.0.0-GA`, `releases/6.0.0-GA/`, immutable); **5.1.1-GA** stays the **PLATINUM BUILD**; 5.0.0-GA is the previous golden, retained immutable. Earlier note: the user designated **5.1.1-GA** (15 November 2026) as the **PLATINUM BUILD**, the master build and first rollback choice; **5.0.0-GA** remains the **GOLDEN BUILD**, the second rollback baseline. Only these two rollback builds are maintained. Earlier note: the user designated **5.0.0-GA** (15 November 2026) as the current **GOLDEN BUILD** and preferred rollback reference; it supersedes 4.0.0-GA, which remains immutable at `GOLDEN-BUILD-4.0.0-GA`. Earlier note: the user designated **4.0.0-GA** (14 November 2026) as the current **GOLDEN BUILD** and preferred rollback reference; it supersedes 3.0.0-GA, which remains immutable at `GOLDEN-BUILD-3.0.0-GA`. Earlier note: the user designated **3.0.0-GA** as the **GOLDEN BUILD** and preferred rollback reference on 10 November 2026. On 10 November 2026, the user explicitly requested folding the tooltip and view-state updates into this canonical version. The prior exact 3.0.0-GA archive/source are preserved at releases/3.0.0-GA-original/ and GOLDEN-BUILD-3.0.0-GA-original. Preserve older release tags and archives. The dataset has a separate private GOLDEN Dataset backup; it must never be published in Git or Pages.

- Keep `v5.1.1-GA`, `PLATINUM-BUILD-5.1.1-GA` and `releases/5.1.1-GA/` immutable unless the user explicitly redesignates a build; restore that exact artifact/checksum for regressions. Do not fold further changes into 5.0.0-GA or 5.1.1-GA. From 5.1.1-GA onward every new change set starts the next minor version (5.2.0-GA, 5.3.0-GA, ...) with its own tag, release notes section, git push and GUS Apps deploy.
- Keep `v5.0.0-GA`, `GOLDEN-BUILD-5.0.0-GA` and `releases/5.0.0-GA/` immutable unless the user explicitly redesignates a build; for regressions restore that exact artifact/checksum.
- Keep `v4.0.0-GA`, `GOLDEN-BUILD-4.0.0-GA` and `releases/4.0.0-GA/` immutable unless the user explicitly redesignates a build; for regressions restore that exact artifact/checksum.
- Keep `v3.0.0-GA`, `GOLDEN-BUILD-3.0.0-GA` and `releases/3.0.0-GA/` immutable unless the user explicitly redesignates a build.
- For future regressions, restore the exact 3.0.0-GA artifact/checksum; follow `docs/GOLDEN_BUILD.md` and preserve unrelated work.
- Application rollback must preserve live GUS epics, comments, release lists, drafts and journal history. Dataset restoration is separate and requires explicit user authorization at restore time.
- Keep credentials, `.local/` state, private dataset backups, session files and deployment tokens out of Git and Pages. Public release metadata may contain backup hashes/status, never dataset records.
- GUS Apps is the authenticated production application. GitHub Pages cannot supply its GUS backend.
- Release notes must distinguish fixture verification from actual production model/session verification.

## Explicit AI evidence requirement

The user explicitly requires summaries to use only provided engineer comments or verified GUS work-item facts. Validate status, completion and release claims against source evidence. Closed is not Released; Ready for Review is not Completed; goals/descriptions are not achieved outcomes. Preserve the applicable month and use dated history for historical transitions. Do not invent comments, status, risk closure or release/completion dates. Keep unknown facts unknown. AI text still requires explicit user review/save before GUS publication.

On 9 November 2026 the user explicitly adopted the EpicPulse guide after reviewing conflicts. This supersedes the earlier oldest-first/month-replacement rule: approved updates are now prepended as new dated entries, append-only, preserving existing rich history byte-for-byte. Goals, verified V2MOM mapping (or engineer-confirmed none) are prerequisites for AI generation/publication; Path to Green for Watch/Blocked or reported blockers is required only when saving/publishing (updated 13 November 2026), never to generate AI summaries. Review Status is a dashboard-only shared enum paired with current GUS Epic Status. Never auto-change Epic Status from a summary.

## Validation speed preference (9 November 2026, tiers 4 December 2026)
The user explicitly requests focused validation. Every code change runs the MUST tier: `node scripts/test.js` (MUST unit + unit tests of the changed modules; git pre-commit hook) and, before every deploy, `node scripts/test.js browser` (scripts/deploy.py runs both). Good-to-have tests (`node scripts/test.js full`, other tests/browser_*.py) run only before marking a LIVE/GOLDEN build or when that feature changes. See docs/TESTING.md and tests/tiers.json. Never add a MUST test to tests/known-failures.txt. Publish the verified GUS Apps change promptly; report Pages status accurately.

## Executive output refinement (10 November 2026)
The user explicitly made Method optional: a verified GUS Project/Measure is sufficient; do not force Method lookup or mapping review when Measure exists. Shareable executive/measure output must contain only validated third-person TPM narrative, grouped by measure and full team name. Keep reporting prefixes, source-fallback fragments, KPI inventories, status badges, missing-context notes and validation diagnostics out of copied prose. Put evidence/failures in separate collapsed inspection. Never fill a failed AI paragraph with raw engineer text or fabricated progress. Preserve actual historical timing, source meaning and review/save controls. Expanded detail tables hide Epic Status and Review Status by default; the parent row always retains both.

## AI dependency recovery (10 November 2026)
AI preview, monthly and executive generation, and individual health-comment publication must not automatically read Google Sheets. Use GUS Project/Measure when available; keep missing measures unassigned and flag them separately without inventing mappings. Method remains optional. Normal generation retains the goal check only; Path to Green is enforced when saving/publishing, never when generating AI summaries; read-only previews may summarize displayed comments without those prerequisites and never write records. Not Started requires Review Status: Planned, Bandwidth Constraints, Dependency-Blocker or To be re-prioritised.

## Completed epic monthly review exemption (10 November 2026)
GUS Health = Completed requires no monthly update. Exclude these epics from missing-update exceptions, awaiting-update filters/counts, monthly coverage requirements and Slack monthly nudges. Preserve existing comments/history. Missing-update warnings use an animated icon only, with accessible month-specific labels and hover text.

## Executive delta cache (10 November 2026)
Reuse successful executive epic analysis from the shared GUS Apps backend until its evidence fingerprint changes; the one-hour window expires source validation, not AI analysis. Revalidate GUS epic/work evidence at most hourly unless manually refreshed or shared local evidence changes. Recompute only changed epics and their affected measure/team consolidations, including month, membership and summary-rule version in cache identity. Never cache rejected drafts as ready or count cache reuse as AI token usage.

## Independent text and expansion controls
Compact/Full Updates changes monthly-text clipping only. Single/all row and group expansion controls must never mutate that mode. Mode changes must not reset expanded rows, collapsed groups, applied filters or dashboard view.

## Automated release to GUS Apps (no manual promotion)

Every requested change follows this sequence end to end without asking the user to promote manually:
1. `git pull`, implement, run focused tests, commit and push to `main`.
2. Stage with `python3 scripts/deploy.py --staging-only` (packages `dist/cfs-release-review-tracker.zip`).
3. Run an independent read-only review (code-review subagent) of `git diff <last deployed commit> HEAD` against `.local/gus-review-rubric.md`. Save its honest verdict (`recommendation`, `summary`, `blockingIssues`, `caveats`; reference the reviewed commit and say whether it was static-only; the final deploy repackages, so match by commit, not ZIP hash) to `.local/platform-review-verdict.json`. Never write an approval the reviewer did not give.
4. If `blockingIssues` is non-empty or the recommendation is Reject: stop, fix or report to the user. Otherwise run `python3 scripts/deploy.py`, which POSTs the verdict to `/api/applets/cfs-release-review-tracker/review-verdict`, promotes with `{"decision":"approve"}`, and verifies the live version.
5. Report git and GUS Apps status accurately (uploaded / activated / verified).

## Release Planning tab

`#pl-save` forces a plan save (flush) and is always visible. `commitPlan(sf,store,teamId,confirm,includeBtl)`: BTL epics are written only when `includeBtl===true`. Release Review lists saved epics with their GUS links from `epic.gusId` / `project.gusId`.

Planner dropdowns are always `H.customSelect`; multi-selects (`msel`, `.ms`) are plan.js-local. Epic plan-only fields: `theme,hrp,v2mom,estimate,status,doc,owners,ownerNames`; workstream: `priority,status,engIds,engNames`. Defaults: priority 0, release = team's 268 (`defRel`). Grid project cells show `data-short` (hub.js customSelect). Only the original epic fields are written to GUS.

**Order is non-negotiable (user, 4 December 2026):** the array order of `plan.epics` and each `epic.workstreams` is the user's ranking (baseline = the order saved today). Drag/Up-Down changes it and saves at once (`eo`/`wo` ops). Never re-sort these arrays. Every view that sorts epics must break ties (after measure/priority, or within a group) by plan order, never by name or theme. tests/browser_must_planner.py guards this. A daily order snapshot (ranks + IDs only, no names: the repo is public) is committed to `order-snapshots/` by `scripts/order-baseline.js daily` (launchd 7:00 AM); main gets that commit every day, so pull before pushing.

Priority is shown as P<n> (select; stored numeric). Workstreams carry a plan-only `priority`. Release Planning is grid-only (no Form view; project names are edited in the `.pl-pstrip` above the grid; grid rows are `tr[data-e]` with `td[data-w]` cells so the shared `onInput` ctx logic applies). Summary cards fold via `P.open`. The Release Planning Summary subtab (`P.tab`, `drawRps`) is read-only and derived from the plan.

Planner view state `P.view` (search, release, line, engineer, theme, group) is session-only, rendered by `drawTools()` into `#pl-tools` and applied in `drawPlanner()`; it must never be written to the plan. Grouped (non-Project) views are read-only for add/remove.

`public/plan.js` (client) + `backend/plan.js` (actions `plan-get|plan-save|plan-refs|plan-commit`). Draft stored as settings key `plan-<teamId>`. Only ABL epics are written to GUS (project -> program, epic -> project + planned release, days -> `Planned_Story_Points__c`); everything else is dashboard-only. Leaders are excluded from capacity via `H.leaderRank(name)`.

hub.js intercepts the Release Planning tab/tile/rail click and opens `#/plan?full` in a new tab (`H.standalone` then enables focus mode); NAV order is home ... plan, status, xslides.

## Executive Slides tab (r96)
`public/exec-slides.js` (Hub page `xslides`) + `backend/exec-slides.js` (actions `xs-source` read-only evidence, `xs-get`, `xs-save`). Deck stored as settings key `xs-r<wins>-<plans>`, revision-checked. Wins = GUS epics of the team's `<name> <wins>` planned releases (latest AI summary `eas-<id>` regardless of fingerprint + latest dated update); plans = planner epics of the plans release in plan order. Slide text is HTML rendered for every user: `cleanHtml` (single-pass allow-list tokenizer) is the XSS guard and `tests/exec-slides.test.js` (MUST) holds the bypass payloads; never loosen it. AI drafts use only the supplied evidence.

Executive Slides (r97): slides follow the CFS readout template (`GCP App Teams - 266 Release Readout.pptx`) on the widescreen size (12192000x6858000 EMU, source scaled by 4/3). `scripts/build_xs_template.py` (run with `python3 -I` on the downloaded deck, stdlib + macOS sips) generates `public/xs-template.js` (export parts, lazy-loaded), `public/xs-layouts.js` (in-app layout art + box positions, eager) and `public/xs-image*.png`; never hand-edit them. The Salesforce-licensed Avant Garde Demi SFDC font is never embedded (public repo; `--embed-sfdc-fonts` is opt-in, do not commit its output). Panel text starts at 14 pt and shrinks in 0.5 pt steps to 7 pt (`--k`/`data-k`); still-overflowing panels get `xs-over`. V1 Dependencies and Risks panel: at most 2 dependencies and 2 risks, each one short sentence (AI: at most 14 words, text clipped to 115 characters), so the small panel stays near the size of the wins and plans panels. Generate saves the deck at once; edits need Save. Download PowerPoint builds the .pptx in the browser from the template (PlanIO.zip) with a Thank-you slide appended. Present ends when the page is left (`S._end`). `server.js` serves `.png` for the fixture. The page hides `#overview-panel` and `#table-card`. `cleanHtml` also balances tags (unmatched closers dropped, open tags closed).

Executive Slides V2 (r98): Generate always asks for the format (`pickFormat`: V1 readout template / V2 executive review), and for V2 asks for optional recent-issue notes.
- `public/exec-slides-v2.js` (`window.XS_V2_INIT(ctx)`) renders and drafts V2 on a 1600x900 design grid (`--u`).
- V2 decks are stored as `xs-v2-r<wins>-<plans>` with `format:'v2'`. `S.ver` is session-only; the toolbar `.xs-fmt` switches between the two decks.
- Slide kinds:
  - `x2title` {kicker,title,subtitle,agenda[],meta};
  - `x2cards` {teamId,title,subtitle,cards[{tone blue|green|orange|red|flag,icon,title,tag,statV,statL,body}]};
  - `x2issue` {kicker,headline,steps[3]{e,h,p},fix,next,lesson}.
- Deck order: title, then every team's accomplishments, then the recent issues, then every team's priorities. The first priority card is the flagship, and priorities keep plan order.
- Recent issues come only from the user's notes (GUS has no record of them); never invent them from GUS.
- A card stat is kept only if its numbers (on number boundaries) and the words of its value and label appear in the evidence prose (`evText`: no IDs, ranks or timestamps; `grounded`).
- AI priorities carry `rank`; `aiPriorities` re-sorts them by plan rank and drops unknown or repeated ranks. The flagship must be rank 1, otherwise the no-AI plan-order draft is used.
- AI issue text is checked against the notes (`numsIn`); the kicker is kept only if the notes name it. The no-AI parser never adds step labels.
- The export runs the same shrink-to-fit on open (`fitText`). The slides and bar controls are inert while `S.busy`; when a save ends without a repaint (it failed, or the user typed during it), `unlock()` frees the page now shown, which may have been re-rendered mid-save.
- An AI priority card carries `epic` (the plan epic's name copied exactly) and is kept only if it equals the plan epic at its `rank` (no relabelling of mismatched cards); kept cards show the plan epic's name, and Generate says when priorities fell back to the plan-order draft. `load()` resets `S.notes`; an untouched, empty notes box on Generate keeps the notes loaded with the V2 deck.
- V2 text is kept short: cards carry at most 3 bullets of about 110 characters with no sub-points, ABL/BTL/ATL and P-labels never appear (`noLine`), and bullets must be outcome-driven; `distinct` drops a bullet that repeats the card title or another bullet and `iconFor` picks its icon.
- Planner to GUS: a workstream created in GUS gets its baseline `gb` at once; `adoptOrphanWs` takes over saved edits nobody is sending; Pull from GUS runs `gusFlushBeforePull` first; an owner difference with no baseline is pushed from the dashboard only with evidence (this browser edited it, or GUS still holds the generic team user), otherwise it is listed unticked and never pulled silently. `gb` is set only when GUS created the story.
- Each Generate records a rough AI usage (`XS_USE`: calls, tokens estimated at 4 characters each, cost at assumed Sonnet-class $3/$15 per million) stored on the deck as `usage` and shown in a small line at the bottom of every V2 slide and under the V1 deck. It is an estimate, not billing data. The V2 logo is the Salesforce cloud from the template (`xs-image5.png`, embedded); the rail icon for Slides is its own rail icon (`slides`) so it magnifies like the others.
- `backend/exec-slides.js` `cleanV2` keeps only the typed fields and runs `cleanHtml` on the html ones.
- V2 exports a standalone read-only HTML file (one script, no contenteditable); it has no PowerPoint export.
- The layout and styling come from the user's executive review HTML. Never copy its content, people or links into this public repo.
- The navy/blue fills inside `.x2` slides follow that template and are the only exception to the no-dark-navy palette rule.
- Colors inside `.x2-in` must use `!important`, because lite.css forces `color:#000!important`.
- Generate and Save return early while `S.busy`. PowerPoint text fills use replacement functions, so `$` patterns are not expanded.

The "Open in GUS" / V2MOM bar (`#gus-links`) is shown only on Planner (`plan`) and Review (`epics`) (`GUS_BAR` in hub.js); keep it off every other page.

Palette: blue-slate accents on light surfaces; no purple or dark-navy fills, and chart SVG elements must set `stroke:none` (global `svg{stroke:currentColor}` otherwise outlines them in black). Overrides sit at the end of `public/hub.css`.

Only user-level preference: default team (`cfs.hub.defaultTeam`, localStorage; falls back to the backend `pref-<userId>` settings key only when browser storage is blocked). Do not add other browser-stored preferences without being asked.
