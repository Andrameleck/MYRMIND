#!/usr/bin/env bash
# Writes the bundled skills, exactly as they are at the commit pinned in scripts/skills.commit, into <destination>.
# Reproducible: the content comes from that commit, whatever a local copy of the skills holds (another revision, uncommitted changes).
# Harmless: a local copy is only read, never switched, cleaned or fetched into.
#   scripts/export-skills.sh <destination>
# For tests: SKILLS_DIR (local copy), SKILLS_URL (where to clone from), SKILLS_PIN (instead of scripts/skills.commit).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEST="${1:?usage: export-skills.sh <destination>}"
DIR="${SKILLS_DIR:-$ROOT/vendor/mattpocock-skills}"
URL="${SKILLS_URL:-https://github.com/mattpocock/skills.git}"
PIN="${SKILLS_PIN:-$(tr -d '[:space:]' < "$ROOT/scripts/skills.commit")}"
SRC="$DIR"
if ! git -C "$DIR" cat-file -e "$PIN^{commit}" 2>/dev/null; then
  SRC="$(mktemp -d)"
  trap 'rm -rf "$SRC"' EXIT
  git clone -q "$URL" "$SRC"
  git -C "$SRC" cat-file -e "$PIN^{commit}" || { echo "export-skills: commit $PIN is not in $URL" >&2; exit 1; }
fi
mkdir -p "$DEST"
git -C "$SRC" archive "$PIN" LICENSE .claude-plugin skills | tar -x -C "$DEST"
printf '%s\n' "$PIN"
