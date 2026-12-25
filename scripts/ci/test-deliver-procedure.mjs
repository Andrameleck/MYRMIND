// The delivery procedure (scripts/deliver.sh) run END TO END in a throwaway repository with FAKE build, install and data-check commands: nothing is built, installed, committed, pushed or published,
// the real extension and the real user data are never touched. The real scripts/deliver.sh and scripts/delivery/* run; the fakes are the packaging script, `code`, the tests, the typecheck and the data fingerprint.
// Each failure is injected by an environment variable read by a fake. Linux/macOS only (bash, unzip).
import './core/isolate.mjs'
import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { rmSync, cpSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync, appendFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync, spawn } from 'node:child_process'

const REAL = new URL('../..', import.meta.url).pathname
const usable = process.platform !== 'win32' && spawnSync('bash', ['-c', 'command -v unzip && command -v git && command -v npm'], { encoding: 'utf8' }).status === 0
const VERSION = '9.8.7'
const made = []   // every temporary folder this file creates is removed at the end (a failure keeps its diagnostics in the assertion message, not in files)
after(() => { for (const d of made) rmSync(d, { recursive: true, force: true }) })
const sh = (cwd, ...a) => spawnSync(a[0], a.slice(1), { cwd, encoding: 'utf8' })

/** A throwaway repository: the real deliver.sh and delivery scripts (copied), links to the real app/, fakes for everything else. */
function fakeRepo() {
  const root = mkdtempSync(join(tmpdir(), 'myrmind-deliver-')); made.push(root); const bin = join(root, '.fakebin'), out = join(root, '.out')
  for (const d of ['scripts/ci', 'tools/typecheck/node_modules/typescript', 'vscode', '.fakebin', '.out']) mkdirSync(join(root, d), { recursive: true })
  cpSync(join(REAL, 'scripts/deliver.sh'), join(root, 'scripts/deliver.sh'))
  cpSync(join(REAL, 'scripts/delivery'), join(root, 'scripts/delivery'), { recursive: true })
  cpSync(join(REAL, 'scripts/user-data-scope.mjs'), join(root, 'scripts/user-data-scope.mjs'))
  for (const d of ['app', 'core']) symlinkSync(join(REAL, d), join(root, d))
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'fake', scripts: { typecheck: 'node -e "process.exit(process.env.FAKE_FAIL===\'typecheck\'?1:0)"' } }))
  writeFileSync(join(root, 'vscode/package.json'), JSON.stringify({ version: VERSION }))
  writeFileSync(join(root, 'scripts/ci/test-fake.mjs'), "import test, { after } from 'node:test'\ntest('fake', () => { if (process.env.FAKE_FAIL === 'tests') throw new Error('injected') })\n")
  writeFileSync(join(root, 'scripts/ci/test-package.mjs'), "process.exit(0)\n")
  // the fake packaging script: a real zip with the layout the procedure reads (extension/package.json, extension/engine/build.json at the HEAD commit)
  writeFileSync(join(root, 'scripts/package-marketplace.sh'), `#!/usr/bin/env bash
set -euo pipefail
[[ \${FAKE_FAIL:-} != build ]] || { echo "fake build failed" >&2; exit 1; }
T=$(mktemp -d); mkdir -p "$T/extension/engine" dist
echo '{"version":"${VERSION}"}' > "$T/extension/package.json"
printf '{"version":"${VERSION}","commit":"%s","dirty":false,"skills":"x"}\\n' "$(git rev-parse HEAD)" > "$T/extension/engine/build.json"
# deterministic bytes (fixed dates, no extra attributes): the same commit gives the same archive, so a second delivery is a second attempt on the SAME artifact
find "$T/extension" -exec touch -d '2026-01-01 00:00:00' {} +
(cd "$T" && zip -qrX "$OLDPWD/dist/curia-${VERSION}.vsix" extension)
`)
  writeFileSync(join(root, 'scripts/user-data.mjs'), `import { readFileSync, writeFileSync, existsSync } from 'node:fs'
const c = '${out}/data-calls'; const n = existsSync(c) ? +readFileSync(c, 'utf8') : 0; writeFileSync(c, String(n + 1))
console.log(process.env.FAKE_FAIL === 'data' && n % 2 === 1 ? 'deadbeef  changed-file' : 'cafe  file')
`)
  writeFileSync(join(bin, 'code'), `#!/usr/bin/env bash
echo "code $*" >> "${out}/code-calls"
case "$1" in
  --install-extension) sleep \${FAKE_SLEEP:-0}; [[ \${FAKE_FAIL:-} != install ]] || { echo "fake install failed" >&2; exit 1; }
    [[ \${FAKE_FAIL:-} != corrupt-registry-during-install ]] || echo '{"not":"a record"}' > "$MYRMIND_DELIVERIES_HOME/build-0000000000000000.json" ;;
  --list-extensions) echo "andrameleck.curia@${VERSION}" ;;
  --version) echo 1.99.0; for i in $(seq 1 20000); do echo "line $i of a long version report"; done ;;   # long on purpose: a pipe to head -n1 would be killed by SIGPIPE (pipefail) and stop the script silently
  *) echo "unexpected: $*" >&2; exit 9 ;;
esac
`)
  chmodSync(join(bin, 'code'), 0o755)
  // other tests of the same run start engines: the real `pgrep` would see them and stop the procedure for a reason that has nothing to do with the case under test
  writeFileSync(join(bin, 'pgrep'), '#!/usr/bin/env bash\nexit 1\n'); chmodSync(join(bin, 'pgrep'), 0o755)
  writeFileSync(join(root, '.gitignore'), 'dist/\ntools/typecheck/node_modules/\n.fakebin/\n.out/\napp\ncore\n')
  for (const c of [['init', '-q'], ['config', 'user.email', 't@t'], ['config', 'user.name', 't'], ['add', '-A'], ['commit', '-qm', 'fake']]) assert.equal(sh(root, 'git', ...c).status, 0)
  return { root, out, registry: join(((d) => (made.push(d), d))(mkdtempSync(join(tmpdir(), 'myrmind-deliver-reg-'))), 'reg'), calls: () => existsSync(join(out, 'code-calls')) ? readFileSync(join(out, 'code-calls'), 'utf8') : '' }
}
// NODE_TEST_CONTEXT is removed: a `node --test` started from inside a test would otherwise behave as a child of this run instead of running the fake tests
const env0 = () => { const e = { ...process.env }; delete e.NODE_TEST_CONTEXT; return e }
// The registry dates its records to the second, and a real delivery takes far longer than that. The fake ones are fast, so two attempts could begin in the same second and tie, and "the latest attempt"
// would be a coin toss (a CI run failed on it). A call therefore starts in a later second than the end of the previous one: the order of the attempts is the order of the calls.
let lastEnd = 0
const deliver = (r, fail = '', extra = {}) => {
  if (Math.floor(Date.now() / 1000) <= lastEnd) spawnSync('sleep', ['1'])
  const res = spawnSync('bash', [join(r.root, 'scripts/deliver.sh')], { cwd: r.root, encoding: 'utf8', env: { ...env0(), PATH: `${r.root}/.fakebin:${process.env.PATH}`, MYRMIND_DELIVERIES_HOME: r.registry, FAKE_FAIL: fail, ...extra } })
  lastEnd = Math.floor(Date.now() / 1000); return res
}
const record = (r, ...a) => spawnSync('node', ['--no-warnings', join(r.root, 'scripts/delivery/deliver-record.mjs'), ...a], { cwd: r.root, encoding: 'utf8', env: { ...process.env, MYRMIND_DELIVERIES_HOME: r.registry } })
const vsix = r => join(r.root, 'dist', `curia-${VERSION}.vsix`)
const kinds = r => existsSync(r.registry) ? readdirSync(r.registry).map(n => n.split('-')[0]).sort() : []
const clean = r => sh(r.root, 'git', 'status', '--porcelain').stdout === ''
const opts = { skip: !usable && 'needs bash, unzip, git and npm (Linux or macOS)', timeout: 120000 }

test('complete delivery: build record before the installation, install record after; state complete; tree unchanged; nothing uninstalled', opts, () => {
  const r = fakeRepo(), res = deliver(r)
  assert.equal(res.status, 0, 'STDERR: ' + res.stderr.slice(-1500) + ' STDOUT-TAIL: ' + res.stdout.slice(-600))
  assert.deepEqual(kinds(r), ['attempt', 'build', 'install']); assert.match(res.stdout, /complete/)
  assert.match(r.calls(), /--install-extension/); assert.doesNotMatch(r.calls(), /uninstall/)
  assert.ok(clean(r), 'the git tree is unchanged')
  assert.equal(record(r, 'status', vsix(r)).status, 0)
})

test('failures before the build record (typecheck, tests, build): nothing is recorded and nothing is installed', opts, () => {
  for (const fail of ['typecheck', 'tests', 'build']) {
    const r = fakeRepo(), res = deliver(r, fail)
    assert.notEqual(res.status, 0, fail); assert.match(res.stderr + res.stdout, fail === 'build' ? /fake build failed/ : /injected|typecheck|tests? failed|fail/i, `${fail}: the injected failure, not another`); assert.deepEqual(kinds(r), [], fail); assert.equal(r.calls(), '', `${fail}: no code call`); assert.ok(clean(r))
  }
})

test('failure to record the build (registry unwritable or unsound): stops BEFORE any installation', opts, () => {
  const r = fakeRepo(); mkdirSync(r.registry, { recursive: true }); writeFileSync(join(r.registry, 'build-1111111111111111.json'), '{"not":"a record"}\n')
  const res = deliver(r); assert.notEqual(res.status, 0); assert.match(res.stderr, /step 3 failed/)
  assert.equal(r.calls(), '', 'code was never called'); assert.deepEqual(kinds(r), ['build'], 'only the pre-existing corrupt file')
  const r2 = fakeRepo(); writeFileSync(r2.registry.replace(/reg$/, 'file'), 'x')
  const bad = spawnSync('bash', [join(r2.root, 'scripts/deliver.sh')], { cwd: r2.root, encoding: 'utf8', env: { ...env0(), PATH: `${r2.root}/.fakebin:${process.env.PATH}`, MYRMIND_DELIVERIES_HOME: r2.registry.replace(/reg$/, 'file') + '/sub' } })
  assert.notEqual(bad.status, 0); assert.equal(r2.calls(), '', 'a registry that cannot be created stops before the installation')
})

test('installation failure: the build record exists, no install record, the delivery is not complete, nothing is uninstalled', opts, () => {
  const r = fakeRepo(), res = deliver(r, 'install')
  assert.notEqual(res.status, 0); assert.match(res.stderr, /fake install failed/); assert.deepEqual(kinds(r), ['attempt', 'build']); assert.doesNotMatch(r.calls(), /uninstall/)
  const st = record(r, 'status', vsix(r)); assert.equal(st.status, 1); assert.match(st.stdout, /attempt-unfinished/); assert.ok(clean(r))
})

test('data verification failure: the finding is recorded (data CHANGED), the delivery is never complete', opts, () => {
  const r = fakeRepo(), res = deliver(r, 'data')
  assert.notEqual(res.status, 0); assert.match(res.stderr, /INCOMPLETE/)
  assert.deepEqual(kinds(r), ['attempt', 'build', 'install'])
  const s = record(r, 'status', vsix(r)); assert.equal(s.status, 1); assert.match(s.stdout, /data-changed/); assert.match(s.stdout, /CHANGED/)
  assert.doesNotMatch(r.calls(), /uninstall/)
})

test('record failure AFTER a successful installation: reported incomplete, not uninstalled; a regularisation completes it without rebuilding or reinstalling', opts, () => {
  const r = fakeRepo(), res = deliver(r, 'corrupt-registry-during-install')
  assert.notEqual(res.status, 0); assert.match(res.stderr, /INCOMPLETE: installed and verified, but the install record was not written/)
  assert.doesNotMatch(r.calls(), /uninstall/); assert.deepEqual(kinds(r), ['attempt', 'build', 'build'], 'attempt, the real build record and the corrupt file; no install record')
  assert.equal(record(r, 'status', vsix(r)).status, 1)
  // the person removes the corrupt file, then declares what was verified elsewhere
  spawnSync('rm', [join(r.registry, 'build-0000000000000000.json')])
  const callsBefore = r.calls(), vsixBefore = readFileSync(vsix(r))
  const runKey = readdirSync(r.registry).filter(n => n.startsWith('attempt-')).map(n => JSON.parse(readFileSync(join(r.registry, n), 'utf8')).run)[0]
  assert.ok(runKey)
  const reg = record(r, 'regularise', vsix(r), '--run', runKey, '--installed-version', VERSION, '--client', 'code 1.99.0', '--user-data', 'unchanged', '--basis', 'extension list read by hand')
  assert.equal(reg.status, 0, reg.stderr)
  assert.equal(record(r, 'status', vsix(r)).status, 0)
  assert.equal(r.calls(), callsBefore, 'no reinstallation'); assert.deepEqual(readFileSync(vsix(r)), vsixBefore, 'no rebuild'); assert.ok(clean(r))
})

test('two deliveries of the same artifact are two attempts and two install events; a third that fails leaves the delivery unfinished although the first two succeeded', opts, () => {
  const r = fakeRepo(); assert.equal(deliver(r).status, 0)
  const second = deliver(r); assert.equal(second.status, 0, second.stderr)
  assert.deepEqual(kinds(r), ['attempt', 'attempt', 'build', 'install', 'install'], 'the same archive: one build record, two attempts, two install events')
  const third = deliver(r, 'install'); assert.notEqual(third.status, 0)
  assert.deepEqual(kinds(r), ['attempt', 'attempt', 'attempt', 'build', 'install', 'install'])
  const s = record(r, 'status', vsix(r)); assert.equal(s.status, 1); assert.match(s.stdout, /attempt-unfinished/, 'the older successes are no proof for the third attempt')
  assert.ok(clean(r))
})

const runKeys = r => readdirSync(r.registry).filter(n => n.startsWith('attempt-')).map(n => JSON.parse(readFileSync(join(r.registry, n), 'utf8'))).sort((a, b) => a.createdAt < b.createdAt ? -1 : 1).map(a => a.run)

test('the final success is the attempt of THIS run: status by key, two attempts of one artifact with different results', opts, () => {
  const r = fakeRepo(); assert.equal(deliver(r).status, 0)
  const bad = deliver(r, 'data'); assert.notEqual(bad.status, 0)                    // second attempt, same archive: the data changed
  const [a, b] = runKeys(r); assert.ok(a && b && a !== b)
  const st = (...x) => record(r, 'status', vsix(r), ...x)
  assert.equal(st('--run', a).status, 0, 'A is complete, whatever came after it'); assert.match(st('--run', a).stdout, new RegExp(`attempt ${a}: complete`))
  assert.equal(st('--run', b).status, 1); assert.match(st('--run', b).stdout, /data-changed/)
  assert.equal(st('--run', 'never-begun').status, 1); assert.match(st('--run', 'never-begun').stdout, /never begun/)
  const general = st(); assert.equal(general.status, 1, 'the general view is the current (latest) attempt'); assert.match(general.stdout, /history: .*complete.*data-changed|history: .*data-changed.*complete/)
  // a third, successful attempt: its own key is complete, and the earlier failure stays in the history
  const ok = deliver(r); assert.equal(ok.status, 0, ok.stderr); const keys = runKeys(r)
  assert.equal(st('--run', keys[2]).status, 0); assert.equal(st('--run', b).status, 1, 'B stays what it was'); assert.equal(st().status, 0)
  assert.match(ok.stdout, new RegExp(`attempt ${keys[2]}: complete`), 'deliver.sh reports the attempt of its own key')
})

test('two deliveries at once: the second stops at once, nothing of it is recorded; a lock left by a dead process is taken over with a warning', opts, async () => {
  const r = fakeRepo()
  const first = spawn('bash', [join(r.root, 'scripts/deliver.sh')], { cwd: r.root, env: { ...env0(), PATH: `${r.root}/.fakebin:${process.env.PATH}`, MYRMIND_DELIVERIES_HOME: r.registry, FAKE_FAIL: '', FAKE_SLEEP: '4' }, stdio: ['ignore', 'pipe', 'pipe'] })
  let out = '', err = ''; first.stdout.on('data', d => { out += d }); first.stderr.on('data', d => { err += d })
  const finished = new Promise(res => first.on('close', code => res(code)))
  for (let i = 0; i < 100 && !r.calls().includes('--install-extension'); i++) await new Promise(res => setTimeout(res, 100))
  assert.match(r.calls(), /--install-extension/, 'the first delivery is installing')
  const second = deliver(r); assert.notEqual(second.status, 0); assert.match(second.stderr, /another delivery is running/)
  assert.deepEqual(runKeys(r).length, 1, 'the refused run recorded nothing')
  assert.equal(await finished, 0, err); assert.ok(!existsSync(join(r.root, 'dist/.deliver.lock')), 'the lock is released')
  // a stale lock
  mkdirSync(join(r.root, 'dist/.deliver.lock')); writeFileSync(join(r.root, 'dist/.deliver.lock/pid'), '999999')
  const third = deliver(r); assert.equal(third.status, 0, third.stderr); assert.match(third.stderr, /taken over/); assert.ok(!existsSync(join(r.root, 'dist/.deliver.lock')))
  assert.ok(clean(r))
})
