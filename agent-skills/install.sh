#!/usr/bin/env bash
# Install the ReleaseIQ agent skills for Claude Code (or any agent that reads ~/.claude/skills).
#   ./agent-skills/install.sh            install into ~/.claude/skills
#   SKILLS_DIR=/path ./agent-skills/install.sh
#   ./agent-skills/install.sh --check    only check node, sf and the GUS login
# The skills are read-only: they query GUS through your own `sf` CLI session and never change a plan or a GUS record.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"                      # the folder that has scripts/riq.js
SKILLS_DIR="${SKILLS_DIR:-$HOME/.claude/skills}"
ORG="${GUS_ORG:-GusProduction}"
ok=1
say() { printf '%s\n' "$*"; }

say "ReleaseIQ skills: tool folder $ROOT"
[ -f "$ROOT/scripts/riq.js" ] || { say "FAIL scripts/riq.js not found next to agent-skills/. Unzip the whole package and run this from it."; exit 1; }

# 1. Node 20+
if command -v node >/dev/null 2>&1; then
  v="$(node -p 'process.versions.node.split(".")[0]')"
  if [ "$v" -ge 20 ]; then say "ok   node $(node -v)"; else say "FAIL node $(node -v): need Node 20 or newer"; ok=0; fi
else say "FAIL node not found: install Node 20+ (https://nodejs.org or nvm)"; ok=0; fi

# 2. Salesforce CLI and a GUS login
if command -v sf >/dev/null 2>&1; then
  say "ok   sf $(sf --version 2>/dev/null | head -1 | awk '{print $1}')"
  if sf org display --target-org "$ORG" --json >/dev/null 2>&1; then say "ok   GUS login ($ORG)"
  else say "WARN no GUS login for '$ORG'. Run: sf org login web --instance-url https://gus.my.salesforce.com --alias $ORG"; fi
else say "FAIL sf not found: npm install -g @salesforce/cli"; ok=0; fi

# 3. The tool loads
if command -v node >/dev/null 2>&1 && ROOT="$ROOT" node -e 'const r = process.env.ROOT; require(r + "/scripts/lib/riq-more"); require(r + "/backend/plan")' 2>/dev/null; then say "ok   scripts/riq.js loads"
else say "FAIL scripts/riq.js does not load (missing backend/ or scripts/lib/?)"; ok=0; fi

[ "${1:-}" = "--check" ] && { [ $ok = 1 ] && exit 0 || exit 1; }
[ $ok = 1 ] || { say "Fix the FAIL lines above, then run this again."; exit 1; }

# 4. Copy the skills, pointing them at this folder
mkdir -p "$SKILLS_DIR"
stamp="$(date +%Y%m%d-%H%M%S)"; BACKUP="${SKILLS_BACKUP_DIR:-$(dirname "$SKILLS_DIR")/skills-backup}/releaseiq-$stamp"   # outside the skills folder, so old copies never load as duplicate skills
for d in "$HERE"/skills/releaseiq-*/; do
  name="$(basename "$d")"; dest="$SKILLS_DIR/$name"
  if [ -e "$dest" ]; then mkdir -p "$BACKUP"; mv "$dest" "$BACKUP/$name"; say "     moved your old $name to $BACKUP/"; fi
  mkdir -p "$dest"
  ROOT="$ROOT" node -e '
    const fs = require("fs"), [src, dst] = process.argv.slice(1), root = process.env.ROOT;
    const q = "\"" + root.replace(/(["\\$`])/g, "\\$1") + "\"";
    fs.writeFileSync(dst, fs.readFileSync(src, "utf8")
      .split("\"${RELEASEIQ_HOME:-$HOME/ReleaseIQ}\"").join("\"${RELEASEIQ_HOME:-" + q.slice(1, -1) + "}\"")
      .split("default `~/ReleaseIQ`").join("installed at `" + root + "`"));' "$d/SKILL.md" "$dest/SKILL.md"
  say "ok   installed $name"
done
say ""
say "Done. Start a new Claude Code session and ask, for example:"
say "  \"list teams in ReleaseIQ\"   \"check <team>'s plan\"   \"is <team> over capacity for 268\""
say "Optional daily run (hygiene, Monday digest, monthly evidence): see agent-skills/README.md, section Schedule."
