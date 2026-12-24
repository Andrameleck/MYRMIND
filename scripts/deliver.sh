#!/usr/bin/env bash
# The delivery cycle of AGENTS.md: check, build the self-contained VSIX, verify it, install it, verify the installation and that the user's data did not change.
# Publishes nothing. Stops at the first failure: an update that fails here is not done.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
[[ -z $(git status --porcelain) ]] || { echo "deliver: the tree is not clean: a package is built from a commit" >&2; exit 1; }
! pgrep -f 'app/cli\.mjs' >/dev/null || { echo "deliver: a MYRMIND engine is running: install after it has stopped" >&2; exit 1; }
# One delivery at a time (two would build into the same dist/ and install over each other): a lock directory, created atomically. A lock whose process is gone is reported and taken over; a live one stops this run.
mkdir -p "$ROOT/dist"; LOCK="$ROOT/dist/.deliver.lock"
if ! mkdir "$LOCK" 2>/dev/null; then
  OTHER="$(cat "$LOCK/pid" 2>/dev/null || true)"
  if [[ -n $OTHER ]] && kill -0 "$OTHER" 2>/dev/null; then echo "deliver: another delivery is running (pid $OTHER): nothing was done" >&2; exit 1; fi
  echo "deliver: a lock left by a delivery that no longer runs (pid ${OTHER:-unknown}) is taken over; check its attempt with deliver-record.mjs status" >&2
  rm -rf "$LOCK"; mkdir "$LOCK" || { echo "deliver: could not take the lock" >&2; exit 1; }
fi
echo $$ > "$LOCK/pid"; trap 'rm -rf "$LOCK"' EXIT
VERSION="$(node -p 'require("./vscode/package.json").version')"
VSIX="$ROOT/dist/curia-$VERSION.vsix"
[[ -d tools/typecheck/node_modules/typescript ]] || npm ci --prefix tools/typecheck --no-audit --no-fund </dev/null
npm run typecheck </dev/null
node --test "scripts/ci/test-*.mjs"
[[ ! -e $VSIX ]] || mv "$VSIX" "${VSIX%.vsix}-before-$(date +%Y%m%d%H%M%S).vsix"   # never overwritten
bash scripts/package-marketplace.sh

TMP="$(mktemp -d)"; trap 'rm -rf "$TMP" "$LOCK"' EXIT
unzip -q "$VSIX" -d "$TMP"
node scripts/ci/test-package.mjs "$TMP/extension"
[[ $(node -p "require('$TMP/extension/package.json').version") == "$VERSION" ]]
[[ $(node -p "require('$TMP/extension/engine/build.json').commit") == "$(git rev-parse HEAD)" ]]

RUN="$(date -u +%Y%m%dT%H%M%SZ)-$$"   # the key of this delivery run: the same key is the same install event (a retry reuses it), another run is another installation
# Step 3: the build record goes to the LOCAL registry, outside the repository (no commit; see docs/technical/delivery-records.md). Failure stops here: nothing has been installed yet.
node scripts/delivery/deliver-record.mjs build "$VSIX" --declared '{"typecheck":"passed","tests":"passed (full suite, run by this script)"}' || { echo "deliver: step 3 failed (build record): nothing installed" >&2; exit 1; }

# Step 3b: this attempt has BEGUN. From here on, an older success is no proof for it: if the script stops before the install record, the registry shows an unfinished attempt.
node scripts/delivery/deliver-record.mjs begin "$VSIX" --run "$RUN" || { echo "deliver: step 3b failed (attempt record): nothing installed" >&2; exit 1; }

node scripts/user-data.mjs > "$TMP/before"
code --install-extension "$VSIX" --force
INSTALLED="$(code --list-extensions --show-versions | grep -i '^andrameleck\.curia@')"
[[ $INSTALLED == *"@$VERSION" ]] || { echo "deliver: installed $INSTALLED, expected $VERSION" >&2; exit 1; }
node scripts/user-data.mjs > "$TMP/after"
CLIENT="code $(code --version | sed -n 1p)"   # sed reads everything: `head -n1` closes the pipe early and, with pipefail, the writer's SIGPIPE could stop the script silently after the installation
if ! diff "$TMP/before" "$TMP/after"; then
  # a finding of failure is kept: it can never make the delivery complete
  node scripts/delivery/deliver-record.mjs install "$VSIX" --installed-version "$VERSION" --client "$CLIENT" --user-data changed --run "$RUN" || echo "deliver: (the finding could not be recorded either)" >&2
  echo "deliver: the user's data changed during the installation: delivery INCOMPLETE" >&2; exit 1
fi
# Step 7: the install event. A failure here does NOT uninstall: the delivery is reported incomplete; `deliver-record.mjs regularise` declares it later without rebuilding or reinstalling.
node scripts/delivery/deliver-record.mjs install "$VSIX" --installed-version "$VERSION" --client "$CLIENT" --user-data unchanged --run "$RUN" || { echo "deliver: INCOMPLETE: installed and verified, but the install record was not written (step 7); the extension was not uninstalled; the attempt $RUN stays unfinished until \`deliver-record.mjs regularise --run $RUN ...\`" >&2; exit 1; }
node scripts/delivery/deliver-record.mjs status "$VSIX" --run "$RUN" || { echo "deliver: INCOMPLETE: the registry does not show a complete delivery" >&2; exit 1; }
echo "deliver: $INSTALLED from $(git rev-parse --short HEAD); $VSIX; $(wc -l < "$TMP/after") data files unchanged. Reload the VS Code window."
