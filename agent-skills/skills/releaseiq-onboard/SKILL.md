---
name: releaseiq-onboard
description: Check whether a team is ready to plan in ReleaseIQ (CFS Release Review Tracker) and list the next steps — GUS scrum team, members, upcoming planned release, release program, ReleaseIQ plan, release window, owners, estimates, engineers, and GUS epics in the release that are not in the plan yet. Read-only checklist with evidence; creates nothing. Use when the user asks "onboard <team> to ReleaseIQ", "is <team> ready for release planning", "what does <team> need to start planning", "set up ReleaseIQ for a new team".
---

# ReleaseIQ Onboard (readiness checklist, read-only)

Agents propose, people approve. This skill checks and explains; it never creates a team, release,
program, plan, epic or GUS record, and does not offer to.

## Tool

```bash
cd "${RELEASEIQ_HOME:-$HOME/ReleaseIQ}"
node scripts/riq.js onboard "<team>"      # any GUS scrum team: id or a unique part of its name (no plan needed)
  --save                                  # also write the JSON to .local/riq/ (git-ignored, private)
```

Read-only `sf` session (org `GusProduction` or `$GUS_ORG`); any write throws. If it says "No GUS
session", tell the user to run `! sf org login web --instance-url https://gus.my.salesforce.com --alias GusProduction`.
If the name matches several teams, show the list it prints and ask which one.

## Output

`steps[]`: `{step, ok, evidence, next}` in order, `ready` (all ok), `members[]`, `candidates[]` (GUS
epics in the team's upcoming planned releases that the plan does not hold, each with its GUS link).

## How to report

1. One line: ready or not, with the team's GUS link.
2. A checklist: ✅/❌ per step with its evidence (counts, release names and dates, program name) and,
   for ❌, the `next` step and who does it (planner user, program owner, GUS admin).
3. Candidates: the count and up to 10 names with links; they come in with **Pull from GUS** in the
   planner, where the person reviews each one.
4. Close with: "Nothing was created or changed."

## Rules

- Only BTL epics stay dashboard-only; Save to GUS creates ABL epics and removes BTL epics from the
  GUS planned release.
- Members and plan names are private: keep them in the terminal or `.local/`; never commit them (the
  repo is public).
