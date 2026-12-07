---
name: releaseiq-plan
description: Check a ReleaseIQ release plan (CFS Release Review Tracker) against engineer capacity, in days — available days per engineer (release window workdays minus leave, holidays and on-call) vs ABL and BTL days, who is over capacity and by how much, team headroom, unestimated and unassigned workstreams — and propose what a person could move or estimate. Read-only. Days only, no story points. Use when the user asks "is <team> over capacity", "capacity for 268", "who is overloaded", "what fits in the release", "which workstreams have no estimate".
---

# ReleaseIQ Plan (capacity in days, proposals only)

Agents propose, people approve. This skill never changes the plan, the order or GUS.

## Tool

```bash
cd "${RELEASEIQ_HOME:-$HOME/ReleaseIQ}"
node scripts/riq.js capacity "<team>"      # team with a ReleaseIQ plan (id or unique part of its name)
node scripts/riq.js plan "<team>"          # the plan itself, in order, with GUS links (for context)
  --save                                   # also write the JSON to .local/riq/ (private)
```

## Output (`capacity`)

- `workdays`: Mon–Fri days in the release window (public holidays are recorded per engineer as `holiday`).
- `engineers[]`: `available`, `leave`, `holiday`, `oncall`, `abl`, `btl`, `ablPct`, `overBy`, `headroom`,
  `epics`. Shared workstreams split their days evenly across their engineers.
- `team`: totals and `unassignedAbl` (ABL days with no engineer).
- `over[]`, `unestimated[]` (workstreams with no days), `unassigned[]`.

The planner's own capacity view counts only engineers on the GUS roster; this tool counts every
engineer the plan names. Say so if numbers differ slightly.

## How to report

1. Team line: available vs ABL days and %, BTL days, unassigned ABL days.
2. Over capacity: each engineer, by how much, and their epics.
3. Proposals (a person decides): move a workstream to someone with headroom, move an epic below the
   line, add an estimate, or assign an engineer. Respect plan order: suggest dropping from the bottom of
   ABL first; never reorder.
4. "Nothing was changed."

Effort is in **days**. Do not convert to story points or discuss a rate.
