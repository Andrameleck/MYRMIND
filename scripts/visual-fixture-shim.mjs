// The text of the `node` shim of the visual fixture (used by scripts/visual-fixture-prepare.mjs, tested by scripts/ci/test-visual-fixture-check.mjs). When the MYRMIND extension starts an engine (a script path ending in
// app/cli.mjs) it appends ONE line with the engine path, the working folder and the two variables MYRMIND_HOME and MYRMIND_CONFIG_HOME, and nothing else; every call is then run by the real node with the same arguments.
// Version probes (-p, -e, -v, --version) are passed through without a record.
/** @param {string} realNode absolute path of the real node @param {string} calls absolute path of the log */
export const shimText = (realNode, calls) => `#!/bin/sh
case "\${1:-}" in -p|-e|-v|--version) exec '${realNode}' "$@";; esac
for a in "$@"; do case "$a" in */app/cli.mjs) printf 'engine=%s cwd=%s home=%s cfg=%s\\n' "$a" "$PWD" "\${MYRMIND_HOME-(unset)}" "\${MYRMIND_CONFIG_HOME-(unset)}" >> '${calls}';; esac; done
exec '${realNode}' "$@"
`
