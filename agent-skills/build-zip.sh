#!/usr/bin/env bash
# Build releases/releaseiq-skills/releaseiq-skills.zip (+ SHA256SUMS) from files tracked in Git only,
# so nothing git-ignored (.local/, backend/*.private.js, dist/) can end up in the download.
#   ./agent-skills/build-zip.sh
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"; cd "$ROOT"
OUT="releases/releaseiq-skills"; TMP="$(mktemp -d)"; PKG="$TMP/ReleaseIQ"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$PKG" "$OUT"
# Only the backend modules the agent tools load (traced, so the list follows the code): never all of backend/.
NEED="$(node -e '
  const M = require("module"), o = M._load, root = process.cwd() + "/", seen = new Set();
  M._load = function (r, p, i) { const f = M._resolveFilename(r, p, i); if (f.startsWith(root + "backend/")) seen.add(f.slice(root.length)); return o.apply(this, arguments); };
  for (const m of ["./scripts/riq.js", "./scripts/riq-schedule.js", "./backend/exec-slides", "./backend/teams.config"]) require(m);
  process.stdout.write([...seen].sort().join("\n"));')"
{ git ls-files -z -- agent-skills scripts/riq.js scripts/riq-schedule.js scripts/lib package.json; printf '%s\n' "$NEED" | tr '\n' '\0'; } \
  | while IFS= read -r -d '' f; do git ls-files --error-unmatch -- "$f" >/dev/null 2>&1 || { echo "refusing: $f is not tracked"; exit 1; }; mkdir -p "$PKG/$(dirname "$f")"; cp -p "$f" "$PKG/$f"; done
# Leader names are not needed by the agent tools: blank them in the packaged copy.
node -e '
  const fs = require("fs"), f = process.argv[1]; let t = fs.readFileSync(f, "utf8");
  t = t.replace(/\b(leaders|allocLeaders):\s*\[[^\]]*\]/g, "$1: []"); fs.writeFileSync(f, t);
  const c = require(f); if (!Array.isArray(c.TEAMS) || c.TEAMS.some(x => x.leaders && x.leaders.length)) { console.error("refusing: teams.config leaders not blanked"); process.exit(1); }' "$PKG/backend/teams.config.js"
cp -p agent-skills/README.md "$PKG/README.md"
chmod +x "$PKG/agent-skills/install.sh"
# Fail closed if anything private slipped in.
if grep -rIlE '/Users/[a-z]|/home/[a-z]' "$PKG"; then echo "refusing: personal paths in the package"; exit 1; fi
if grep -rIlE '[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.(com|net|org|io)' "$PKG" | grep -v 'agent-skills/build-zip.sh'; then echo "refusing: email addresses in the package"; exit 1; fi
if find "$PKG" -name '*.private.*' -o -name '.local' -o -name '.env' | grep .; then echo "refusing: private files in the package"; exit 1; fi
( cd "$TMP" && rm -f "$ROOT/$OUT/releaseiq-skills.zip" && TZ=UTC find ReleaseIQ -exec touch -t 202601010000 {} + && zip -qrX "$ROOT/$OUT/releaseiq-skills.zip" ReleaseIQ )
( cd "$OUT" && shasum -a 256 releaseiq-skills.zip > SHA256SUMS && cat SHA256SUMS )
unzip -l "$OUT/releaseiq-skills.zip" | tail -1
