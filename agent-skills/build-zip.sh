#!/usr/bin/env bash
# Build releases/releaseiq-skills/releaseiq-skills.zip (+ SHA256SUMS) from files tracked in Git only,
# so nothing git-ignored (.local/, backend/*.private.js, dist/) can end up in the download.
#   ./agent-skills/build-zip.sh
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"; cd "$ROOT"
OUT="releases/releaseiq-skills"; TMP="$(mktemp -d)"; PKG="$TMP/ReleaseIQ"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$PKG" "$OUT"
git ls-files -z -- agent-skills backend scripts/riq.js scripts/riq-schedule.js scripts/lib package.json \
  | while IFS= read -r -d '' f; do mkdir -p "$PKG/$(dirname "$f")"; cp -p "$f" "$PKG/$f"; done
cp -p agent-skills/README.md "$PKG/README.md"
chmod +x "$PKG/agent-skills/install.sh"
# Fail closed if anything private slipped in.
if grep -rIlE '/Users/[a-z]|/home/[a-z]' "$PKG"; then echo "refusing: personal paths in the package"; exit 1; fi
if find "$PKG" -name '*.private.*' -o -name '.local' -o -name '.env' | grep .; then echo "refusing: private files in the package"; exit 1; fi
( cd "$TMP" && rm -f "$ROOT/$OUT/releaseiq-skills.zip" && TZ=UTC find ReleaseIQ -exec touch -t 202601010000 {} + && zip -qrX "$ROOT/$OUT/releaseiq-skills.zip" ReleaseIQ )
( cd "$OUT" && shasum -a 256 releaseiq-skills.zip > SHA256SUMS && cat SHA256SUMS )
unzip -l "$OUT/releaseiq-skills.zip" | tail -1
