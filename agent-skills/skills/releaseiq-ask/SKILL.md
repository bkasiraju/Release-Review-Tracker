---
name: releaseiq-ask
description: Answer questions about ReleaseIQ release plans (CFS Release Review Tracker) — which epics a team has, what is ABL/BTL, who owns or works on what, effort in days, planned release, project/outcome, order, what is waiting for GUS — read-only, from the live ReleaseIQ plan and GUS, with a GUS link for every record cited. Use when the user asks "what's in <team>'s plan", "which epics are ABL for 268", "who is on <epic>", "how many days does <team> have planned", "is <epic> linked to GUS", "list teams in ReleaseIQ". Never changes anything.
---

# ReleaseIQ Ask (read-only Q&A)

Answers questions about a team's ReleaseIQ plan. **Read-only**: it never edits a plan or a GUS record.
GUS is the source of truth for GUS fields; the ReleaseIQ plan is the source for planning-only fields
(ABL/BTL, order, workstream days before they are saved to GUS).

## Tool

Repo: `$RELEASEIQ_HOME` (default `~/ReleaseIQ`; set by `agent-skills/install.sh`). Uses the user's own `sf` CLI session (org
`GusProduction`, or `$GUS_ORG`) through a read-only adapter (`scripts/lib/gus-readonly.js`): queries and
GETs only, any write throws.

```bash
cd "${RELEASEIQ_HOME:-$HOME/ReleaseIQ}"
node scripts/riq.js teams                 # teams that have a ReleaseIQ plan (+ GUS team link)
node scripts/riq.js plan "<team>"         # one plan: projects, epics (rank, line, release, owners, ABL days, GUS link, waitingForGus), workstreams (days, engineers, GUS link)
```

`<team>` is a scrum team id or a unique part of its name. If the name is ambiguous the tool lists the
matches: ask the user which one, do not guess. If it says "No GUS session", tell the user to run
`! sf org login web --instance-url https://gus.my.salesforce.com --alias GusProduction`.

Pipe through `jq` to answer narrowly instead of reading the whole JSON, e.g.
`node scripts/riq.js plan "<team>" | jq '.epics[] | select(.line=="ABL" and .release=="268") | {name, effortDaysABL, link}'`.

## How to answer

1. Run the narrowest command that answers the question.
2. Answer in plain sentences or a short table. **Every epic / workstream / project you cite carries its
   GUS link** (`link` field). If a record has no `gusId`, say "not in GUS yet" instead of a link.
3. Say where each fact comes from: "ReleaseIQ plan" (line, order, days, waiting for GUS) or GUS.
   Effort is days of ABL workstreams; GUS stores it as Planned Story Points when the plan is saved.
4. Do not infer what is not in the data. If asked for something the tool does not return (story status
   history, sprint data), say so; you may run `sf data query` (SOQL SELECT only) for it. Never run `sf data create/update/delete/upsert/import`, `sf apex`, or any other command that changes data.
5. Never edit. If the user wants a change, tell them where to make it (ReleaseIQ planner or GUS), or
   suggest the `releaseiq-hygiene` skill for a list of proposed fixes.

## Privacy

Plan content (names, people) is private. Do not paste it into Slack, Git, Pages or other external
services unless the user asks and confirms the channel. `--save` writes to `.local/riq/` (git-ignored).
