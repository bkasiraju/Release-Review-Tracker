# ReleaseIQ agent skills

Six read-only skills that let Claude Code (or any agent that reads `~/.claude/skills`) answer questions
about ReleaseIQ release plans and prepare work for a person to approve. **Agents propose, people approve:**
no skill changes a plan or a GUS record. GUS stays the source of truth, and every answer carries the GUS
link it came from.

| Skill | Ask it | Tool command |
|-------|--------|--------------|
| `releaseiq-ask` | "what's in &lt;team&gt;'s plan", "which epics are ABL for 268" | `riq.js teams`, `riq.js plan` |
| `releaseiq-hygiene` | "check &lt;team&gt;'s plan", "what's out of sync with GUS" | `riq.js hygiene` |
| `releaseiq-onboard` | "is &lt;team&gt; ready to plan in ReleaseIQ" | `riq.js onboard` |
| `releaseiq-plan` | "is &lt;team&gt; over capacity for 268" (days only) | `riq.js capacity` |
| `releaseiq-monthly-review` | "draft the November updates for &lt;team&gt;" | `riq.js evidence` |
| `releaseiq-exec-readout` | "exec readout for &lt;team&gt; 266 to 268" | `riq.js readout` |

## Set up (5 minutes)

1. **Download** [`releaseiq-skills.zip`](../releases/releaseiq-skills/releaseiq-skills.zip) and check it
   against [`SHA256SUMS`](../releases/releaseiq-skills/SHA256SUMS):
   `shasum -a 256 -c SHA256SUMS`.
2. **Unzip** it where you want the tools to live, for example your home folder. This creates `ReleaseIQ/`.
3. **Prerequisites:**
   - Node 20 or newer.
   - The Salesforce CLI (`npm install -g @salesforce/cli`).
   - A GUS login:
     ```bash
     sf org login web --instance-url https://gus.my.salesforce.com --alias GusProduction
     ```
     To use another alias, set `GUS_ORG`.
4. **Install** the skills:
   ```bash
   cd ~/ReleaseIQ && ./agent-skills/install.sh
   ```
   The installer checks Node, `sf` and your GUS login, then copies the six skills into `~/.claude/skills`
   (or `$SKILLS_DIR`), pointed at the folder you unzipped. An existing copy of a skill is never deleted: it is moved to `~/.claude/skills-backup/releaseiq-<date-time>/`, outside the skills folder so it does not load twice.
   Run `./agent-skills/install.sh --check` at any time to recheck the prerequisites.
5. **Use it:** start a new Claude Code session and ask "list teams in ReleaseIQ".

You can also run the tool directly: `node scripts/riq.js teams` prints JSON. Add `--save` to keep a copy
in `.local/riq/`.

## Package contents

The package holds only the agent tool layer, not the ReleaseIQ web app:

- `agent-skills/`: the skills, this README, the installer and an optional launchd template.
- `scripts/riq.js`: the read-only command line tool.
- `scripts/riq-schedule.js`: the daily runner.
- `scripts/lib/`: the read-only GUS adapter, hygiene rules and the onboarding, evidence, capacity, digest and readout logic.
- `backend/`: only the shared plan, store and rule modules the tool loads (traced at build time). It has no npm dependencies. Team leader names and ids are emptied in this copy.

## Safety

- **Read-only GUS.** `scripts/lib/gus-readonly.js` allows only queries and GETs, and never to a host other than your GUS instance. Any create, update, delete or upsert throws before anything is sent.
- **Proposals, not changes.** Hygiene findings and monthly drafts are proposals. A person approves them in the ReleaseIQ planner's Suggestions inbox, or applies them in GUS.
- **Private output stays local.** Plan names, people and evidence are kept in the terminal or `.local/`, which is git-ignored. Don't commit them or paste them into Slack.
- **No Slack.** The weekly digest is written to `.local/riq/` only.

## Schedule (optional, macOS)

`scripts/riq-schedule.js` runs these jobs, each once per period:

- hygiene for every team, daily;
- a digest on Mondays;
- monthly evidence on the 1st to the 5th of the month.

To schedule it, fill in `agent-skills/launchd/riq-agents-daily.plist.template` as described in its header, then load it with `launchctl`. To try it without running anything, use `node scripts/riq-schedule.js --dry-run`.

## Updating

To update, download the new zip, unzip it over the old folder and run `./agent-skills/install.sh` again.
The skill sources are in [`agent-skills/skills/`](skills/).
