#!/usr/bin/env bash
# Package and install the VS Code extension from vscode/.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT/vscode"
rm -rf engine   # a build leftover of the Marketplace package: this install runs the repository itself (root.txt)
printf "%s\n" "$ROOT" > root.txt
npx --yes @vscode/vsce package --allow-missing-repository --skip-license -o myrmind.vsix
# Earlier identifiers of the extension: two copies would both show up.
for old in local.agent-harness local.curia andrameleck.curia; do code --uninstall-extension "$old" >/dev/null 2>&1 || true; done
code --install-extension myrmind.vsix --force
