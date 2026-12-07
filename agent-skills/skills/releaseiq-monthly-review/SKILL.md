---
name: releaseiq-monthly-review
description: Prepare a team's monthly epic health updates for ReleaseIQ (CFS Release Review Tracker) from GUS evidence — finds started epics with no update for the review month, drafts an update only from the work items that moved that month (with links), lists the epics that need a nudge to their owner, and writes a proposals file a person imports into the planner's Suggestions inbox to approve. Never publishes to GUS. Use when the user asks "draft the monthly updates for <team>", "monthly review prep", "which epics are missing their November update", "nudge owners for updates".
---

# ReleaseIQ Monthly Review (drafts for approval)

Agents propose, people approve. GUS stays the source of truth. Every draft shows its evidence.
This skill drafts; a person approves in ReleaseIQ and publishes with the usual Release Review step.

## 1. Gather the evidence

```bash
cd "${RELEASEIQ_HOME:-$HOME/ReleaseIQ}"
node scripts/riq.js evidence "<team>" --month YYYY-MM --save     # default review month: ask, usually the previous month
```

Read-only `sf` session; any write throws. Per linked epic: `health`, `monthUpdate` (the comment already in
GUS for that month), `pathToGreen`, `workInMonth[]` (work items whose status changed or that closed in the
month, with `changes[]` and GUS links), `needsUpdate`, `canDraft`, `nudge`.

- `needsUpdate`: started epic (not Completed, not Not Started) without an update for the month.
- `canDraft`: needs an update and has work evidence for the month. Draft these.
- `nudge`: needs an update and has no evidence. Do not invent one: list it for the owner.
- Completed and Not Started epics need nothing; do not draft or nudge them.

## 2. Draft (only from the evidence)

For each `canDraft` epic write 2–5 plain sentences: what moved (by work item), what is next if a
work item says so, and any risk already written in GUS (Path to Green). Rules:

- Closed is not Released. Ready for Review is not Completed. A goal is not an outcome.
- No numbers, dates, customers or results that are not in the evidence. Unknown stays unknown.
- Never repeat an existing `monthUpdate`; if one exists the epic is not in the list.

Show the drafts to the user first. Then write `.local/riq/proposals-<team>-<month>.json`:

```json
{"proposals":[{"kind":"monthly-draft","epicId":"<epicId from evidence>","gusId":"<gusId>","month":"YYYY-MM",
  "text":"<draft>","evidence":[{"label":"W-123 In Progress → Closed (Nov 20)","link":"<work item link>"}],
  "source":"releaseiq-monthly-review"}]}
```

Every proposal needs at least one evidence item; links must be GUS record links (others are dropped).

## 3. Hand off (a person does this)

1. ReleaseIQ → Release Planning → the team → **Suggestions** → **Import proposals file**.
2. Review each draft, edit if needed, **Approve**: it becomes the epic's saved Release Review draft for
   that month (not published).
3. Release Review → the epic → **Review & publish** sends it to GUS.

For `nudge` epics give the user a list (epic, owner from the plan, GUS link). Posting nudges to Slack
needs the user to ask and to confirm the channel first; never post on your own.

## Privacy

Drafts, names and evidence stay in the terminal and `.local/` (git-ignored); never commit them.
