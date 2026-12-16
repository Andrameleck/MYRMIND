#!/usr/bin/env bash
# Build the self-contained extension (the engine inside it) for the VS Code Marketplace: dist/curia-<version>.vsix
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
cleanup() { rm -rf vscode/engine vscode/LICENSE; }
trap cleanup EXIT
cleanup
rm -f vscode/root.txt   # points to this machine: must not be shipped (install-extension.sh writes it again)
mkdir -p vscode/engine dist
# Tracked files only: never the local configuration, keys or generated files.
git ls-files -z package.json package-lock.json LICENSE lib forum dsh plugins scripts config/providers.example.json core strategies adapters app \
  | xargs -0 cp --parents -t vscode/engine
cp LICENSE vscode/LICENSE
# The agent skills (MIT) go inside the package: the user does not need git.
SKILLS=vendor/mattpocock-skills
[[ -d $SKILLS ]] || git clone -q https://github.com/mattpocock/skills.git "$SKILLS"
mkdir -p "vscode/engine/$SKILLS"
cp -r "$SKILLS/LICENSE" "$SKILLS/.claude-plugin" "$SKILLS/skills" "vscode/engine/$SKILLS/"
VERSION="$(node -p 'require("./vscode/package.json").version')"
cd vscode
npx --yes @vscode/vsce package -o "$ROOT/dist/curia-$VERSION.vsix"
