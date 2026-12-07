---
name: releaseiq-hygiene
description: Check ReleaseIQ release plans (CFS Release Review Tracker) for hygiene problems and PROPOSE fixes for a person to apply — missing owners, projects, releases, estimates or engineers; duplicate workstreams; dashboard vs GUS drift (name, planned release, planned effort, project, workstream name/assignee); stale monthly health comments; edits stuck waiting for GUS. Read-only; never applies a fix. Use when the user asks "check <team>'s plan", "plan hygiene", "what's out of sync with GUS", "which epics are missing an update", "anything stuck saving to GUS", "audit all ReleaseIQ teams".
---

# ReleaseIQ Hygiene (proposals only)

Runs read-only checks over a team's ReleaseIQ plan and the GUS records it links to, and returns
findings with **evidence** (the dashboard value and the GUS value) and a **proposal**. Agents propose,
people approve: this skill never changes a plan or a GUS record, and does not offer to.

## Tool

```bash
cd "${RELEASEIQ_HOME:-$HOME/ReleaseIQ}"
node scripts/riq.js hygiene "<team>"               # one team (id or unique part of the name)
node scripts/riq.js hygiene --all                  # every team with a plan (~1 min)
  --month YYYY-MM   health review month (default: the previous month)
  --no-gus          plan-only checks (skips drift, missing records and health)
  --save            also write the JSON to .local/riq/ (git-ignored, private)
```

Read-only `sf` session (org `GusProduction` or `$GUS_ORG`); any write throws. If it says "No GUS
session", tell the user to run `! sf org login web --instance-url https://gus.my.salesforce.com --alias GusProduction`.

## Rules (scripts/lib/hygiene.js)

| Rule | Severity | Meaning |
|---|---|---|
| `gus-stuck` | high | An edit has waited for GUS more than 10 minutes |
| `gus-missing` | high | The linked GUS epic/story cannot be read (deleted or no access) |
| `drift-epic` | high | ABL epic: name, planned release, planned effort or project differs from GUS |
| `drift-ws` | medium | Workstream name or assignee differs from its GUS story |
| `health-stale` | medium | Started epic (not Completed / Not Started) has no comment for the review month. Stricter than the app's Notify list, which also nudges Not Started epics; say so if asked to compare |
| `epic-no-owner`, `epic-no-project` | medium | Gaps on the dashboard |
| `ws-no-days`, `ws-no-engineer` | medium | Workstream without an estimate or an engineer |
| `ws-duplicate` | medium | Same workstream name twice in an epic, or one GUS story linked twice |
| `btl-in-release` | medium | BTL epic still tagged to a GUS Planned Release; Save to GUS (or the background sync) removes it |
| `epic-no-release` | low | ABL epic without a planned release |

Effort drift compares ABL workstream days with GUS Planned Story Points; it is not reported when GUS
matches the total including BTL workstreams (a save with "include BTL"). `skipped` lists rules that did
not run (e.g. with `--no-gus`); say so in the answer.

## How to report

1. Lead with counts per team and rule, most severe first (`jq '.teams[] | {team, counts}'`).
2. For each finding you show: what is wrong (`what`), the **evidence** (dashboard vs GUS values), the
   **GUS link(s)** (`epic.link`, `workstream.link`) and the **proposal** (`proposal.action`). Group the
   many-of-a-kind ones (e.g. 40 `ws-no-days` in one epic) into one line with a count.
3. State plainly: "Nothing was changed. These are proposals; apply them in the ReleaseIQ planner or
   GUS." For drift, the person decides which side is right (Pull from GUS / Save to GUS in the planner).
4. Never apply a fix, write to GUS, or post anywhere. Sending results to Slack requires the user to ask
   and to confirm the channel first.

## Privacy

Findings contain plan names and people. Keep them in the terminal or `.local/`; never commit them
(the repo is public).
