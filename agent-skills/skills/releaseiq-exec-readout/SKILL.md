---
name: releaseiq-exec-readout
description: Prepare the executive release readout for a team in ReleaseIQ (CFS Release Review Tracker) — wins from the finished release (GUS health, latest update, Path to Green, saved AI summary) and plans for the next release in plan order, plus suggested items for the issues slide (at-risk epics with their evidence) and wins that still lack a saved summary. Feeds the V1 readout or V2 executive review deck in ReleaseIQ → Executive Slides. Read-only. Use when the user asks "exec readout for <team> 266 to 268", "prepare the release readout", "what goes on the issues slide", "executive slides for <team>".
---

# ReleaseIQ Exec Readout (evidence for the deck)

Agents propose, people approve. This skill gathers and suggests; the deck is built and edited by a
person in ReleaseIQ. It never changes GUS, the plan or a saved deck.

## Tool

```bash
cd "${RELEASEIQ_HOME:-$HOME/ReleaseIQ}"
node scripts/riq.js readout "<team>" --wins 266 --plans 268 [--save]
```

Uses the same evidence as the Executive Slides page (`backend/exec-slides.js` source): `winsEpics[]`
(GUS epics in the team's "<…> 266" planned releases, with `health`, `update`, `pathToGreen`, `ai` = the
latest saved AI summary or null), `planEpics[]` (plan epics for 268 in plan order; ABL shown as ATL),
`suggestedIssues[]`, `noApprovedSummary[]`, `formats` (`v1` deck id `r266-268`, `v2` deck id `v2-r266-268`).

## How to report

1. Ask which format if the user did not say: **V1** readout template or **V2** executive review.
2. Wins: headline per epic from `ai.headline` when present, otherwise the GUS `update`; cite GUS links.
   List `noApprovedSummary` epics: the person can generate/approve a summary in Release Review first.
3. Plans: in the given order; never reorder or re-rank.
4. Issues slide: offer `suggestedIssues` (epic, health, why = Path to Green) for the person to keep or drop.
5. Hand off: ReleaseIQ → Executive Slides → team, releases, format → edit → Save.

Rules: Closed is not Released; a goal is not an outcome; unknown stays unknown. Deck content is
private: keep it in the terminal or `.local/`, never commit it.
