#!/usr/bin/env bash
# Build the self-contained extension (the engine inside it): dist/curia-<version>.vsix
# The engine is only what the single core needs: core, strategies, adapters, app and the bundled skills. No dependency.
# Set MYRMIND_OUT to build elsewhere (a folder): nothing is published by this script.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
OUT="${MYRMIND_OUT:-$ROOT/dist}"
cleanup() { rm -rf "$ROOT/vscode/engine" "$ROOT/vscode/LICENSE" "$ROOT/vscode/CHANGELOG.md"; }
trap cleanup EXIT
cleanup
rm -f vscode/root.txt   # points to this machine: must not be shipped (install-extension.sh writes it again)
mkdir -p vscode/engine "$OUT"
# Tracked files only: never the local configuration, keys or generated files.
git ls-files -z package.json LICENSE core strategies adapters app \
  | xargs -0 cp --parents -t vscode/engine
cp LICENSE vscode/LICENSE
# The agent skills (MIT) go inside the package: the user does not need git.
SKILLS=vendor/mattpocock-skills
# A fresh clone takes the pinned commit, so that one repository commit gives one package content.
if [[ ! -d $SKILLS ]]; then
  git clone -q https://github.com/mattpocock/skills.git "$SKILLS"
  git -C "$SKILLS" checkout -q "$(cat scripts/skills.commit)"
fi
mkdir -p "vscode/engine/$SKILLS"
cp -r "$SKILLS/LICENSE" "$SKILLS/.claude-plugin" "$SKILLS/skills" "vscode/engine/$SKILLS/"
VERSION="$(node -p 'require("./vscode/package.json").version')"
# What the package was built from: version, commit and skills, so that any installed copy can be traced.
printf '{"version":"%s","commit":"%s","dirty":%s,"skills":"%s"}\n' "$VERSION" "$(git rev-parse HEAD)" \
  "$([[ -z $(git status --porcelain --untracked-files=no) ]] && echo false || echo true)" "$(git -C "$SKILLS" rev-parse HEAD)" > vscode/engine/build.json
cp CHANGELOG.md vscode/CHANGELOG.md
cd vscode
npm ci --prefix "$ROOT/tools/vsce" --no-audit --no-fund >/dev/null
"$ROOT/tools/vsce/node_modules/.bin/vsce" package --allow-missing-repository -o "$OUT/curia-$VERSION.vsix"
