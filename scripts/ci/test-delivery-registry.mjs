// The local delivery registry (scripts/delivery/registry.mjs, deliver-record.mjs): location, idempotent writes, per-step records, failures, resumption, regularisation. Fake HOME and registries, fake archives,
// nothing real is built, installed, committed, pushed or published. The repository tree is checked unchanged.
import './core/isolate.mjs'
import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { deflateRawSync, crc32 } from 'node:zlib'
import { mkdtempSync, writeFileSync, readFileSync, readdirSync, existsSync, mkdirSync, symlinkSync, rmSync, statSync, chmodSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { resolveRegistry, assertOutside, isInside, putRecord, stateOf, deliveryState, OVERRIDE_VARIABLE } from '../delivery/registry.mjs'
import { userDataScope } from '../user-data-scope.mjs'
import { buildRecord, eventRecord, validateSet, readRecords, BUILD_JSON, archiveSha256 } from '../delivery/records.mjs'

function zip(entries) {
  const parts = [], central = []; let offset = 0
  for (const [name, content] of entries) {
    const data = Buffer.from(content), n = Buffer.from(name), body = deflateRawSync(data), c = crc32(data)
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x800, 6); h.writeUInt16LE(8, 8); h.writeUInt32LE(c, 14); h.writeUInt32LE(body.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(n.length, 26)
    const d = Buffer.alloc(46); d.writeUInt32LE(0x02014b50, 0); d.writeUInt16LE(20, 4); d.writeUInt16LE(20, 6); d.writeUInt16LE(0x800, 8); d.writeUInt16LE(8, 10); d.writeUInt32LE(c, 16); d.writeUInt32LE(body.length, 20); d.writeUInt32LE(data.length, 24); d.writeUInt16LE(n.length, 28); d.writeUInt32LE(offset, 42)
    parts.push(h, n, body); central.push(d, n); offset += 30 + n.length + body.length
  }
  const cd = Buffer.concat(central), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(entries.length, 8); e.writeUInt16LE(entries.length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(offset, 16)
  return Buffer.concat([...parts, cd, e])
}
const COMMIT = 'b'.repeat(40)
const vsixBytes = (o = {}) => zip([['extension/package.json', '{"a":1}'], [BUILD_JSON, JSON.stringify({ version: '1.2.3', commit: COMMIT, dirty: false, ...o })]])
const made = []
after(() => { for (const d of made) rmSync(d, { recursive: true, force: true }) })
const tmp = () => { const d = mkdtempSync(join(tmpdir(), 'myrmind-registry-test-')); made.push(d); return d }
const SCRIPT = new URL('../delivery/deliver-record.mjs', import.meta.url).pathname
const ROOT = new URL('../..', import.meta.url).pathname
let tick = 0   // each command is one second later than the previous one: the order of events never depends on the speed of the machine
const run = (reg, ...a) => spawnSync('node', ['--no-warnings', SCRIPT, ...a], { encoding: 'utf8', env: { ...process.env, [OVERRIDE_VARIABLE]: reg, MYRMIND_DELIVERY_NOW: new Date(Date.parse('2026-12-24T10:00:00Z') + 1000 * ++tick).toISOString() } })
const tree = () => spawnSync('git', ['status', '--porcelain'], { cwd: ROOT, encoding: 'utf8' }).stdout

test('location: override first (absolute only), then the platform standard, else an explicit failure', () => {
  assert.deepEqual(resolveRegistry({ env: { [OVERRIDE_VARIABLE]: '/x/reg', XDG_DATA_HOME: '/y' }, platform: 'linux', home: '/h' }), { dir: '/x/reg', source: 'override' })
  assert.throws(() => resolveRegistry({ env: { [OVERRIDE_VARIABLE]: 'relative/reg' }, platform: 'linux', home: '/h' }), /absolute/)
  assert.deepEqual(resolveRegistry({ env: { XDG_DATA_HOME: '/y/data' }, platform: 'linux', home: '/h' }), { dir: '/y/data/myrmind-deliveries', source: 'XDG_DATA_HOME' })
  assert.equal(resolveRegistry({ env: { XDG_DATA_HOME: 'relative' }, platform: 'linux', home: '/h' }).dir, '/h/.local/share/myrmind-deliveries', 'a relative XDG_DATA_HOME is ignored')
  assert.equal(resolveRegistry({ env: {}, platform: 'linux', home: '/h' }).dir, '/h/.local/share/myrmind-deliveries')
  assert.equal(resolveRegistry({ env: {}, platform: 'darwin', home: '/Users/a' }).dir, '/Users/a/Library/Application Support/myrmind-deliveries')
  assert.equal(resolveRegistry({ env: { LOCALAPPDATA: 'C:\\Users\\a\\AppData\\Local' }, platform: 'win32', home: 'C:\\Users\\a' }).dir, 'C:\\Users\\a\\AppData\\Local\\myrmind-deliveries')
  assert.throws(() => resolveRegistry({ env: {}, platform: 'win32', home: 'C:\\Users\\a' }), /no reliable location/)
  assert.throws(() => resolveRegistry({ env: {}, platform: 'linux', home: '' }), /no reliable home/)
})

test('a write is idempotent for the same record, stops on a different content or an unreadable file, and never overwrites', () => {
  const dir = join(tmp(), 'reg'), a = vsixBytes()
  const rec = buildRecord({ archive: a, file: 'f.vsix', now: '2026-12-24T10:00:00Z' })
  assert.equal(putRecord(dir, rec), 'written'); assert.equal(putRecord(dir, rec), 'already-present')
  const path = join(dir, `build-${rec.id}.json`)
  writeFileSync(path, readFileSync(path, 'utf8') + ' ')            // same name, other bytes
  assert.throws(() => putRecord(dir, rec), /different content/)
  rmSync(path); mkdirSync(path)                                    // a name that can not be read as a file
  assert.throws(() => putRecord(dir, rec), /can not be read/)
  assert.throws(() => putRecord(join(tmp(), 'r2'), { ...rec, version: '9.9.9' }), /not sound/)
})

const OK = ['--installed-version', '1.2.3', '--client', 'code 1.0', '--user-data', 'unchanged']
const begin = (reg, f, key) => run(reg, 'begin', f, '--run', key)
const done = (reg, f, key, ...ud) => run(reg, 'install', f, ...(ud.length ? ['--installed-version', '1.2.3', '--client', 'code 1.0', '--user-data', ud[0]] : OK), '--run', key)
const status = (reg, f) => { const r = run(reg, 'status', f); return { code: r.status, out: r.stdout } }
const fresh = () => { const reg = join(tmp(), 'reg'), f = join(tmp(), 'curia-1.2.3.vsix'); writeFileSync(f, vsixBytes()); run(reg, 'build', f); return { reg, f } }
const at = (n, ms = 0) => new Date(Date.parse('2026-12-24T10:00:00Z') + n * 1000 + ms).toISOString().replace(/\.\d+Z$/, 'Z')

test('step by step: build, begin, install, status; the registry validates alone and the tree is unchanged', () => {
  const before = tree(), reg = join(tmp(), 'reg'), f = join(tmp(), 'curia-1.2.3.vsix'); writeFileSync(f, vsixBytes())
  assert.equal(status(reg, f).code, 1, 'nothing yet: not complete')
  let r = run(reg, 'build', f); assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /build record: written/)
  assert.match(status(reg, f).out, /build-recorded/); assert.equal(status(reg, f).code, 1)
  assert.match(run(reg, 'build', f).stdout, /already-present/, 'a repeated build step reuses the record')
  assert.match(done(reg, f, 'r1').stderr, /never begun/, 'an install event needs its attempt')
  r = begin(reg, f, 'r1'); assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /attempt: written/)
  assert.match(begin(reg, f, 'r1').stdout, /already-present/)
  assert.match(status(reg, f).out, /attempt-unfinished/); assert.equal(status(reg, f).code, 1, 'begun, not finished')
  r = done(reg, f, 'r1'); assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /install record: written/); assert.match(r.stdout, /automated fingerprint/)
  assert.match(done(reg, f, 'r1').stdout, /already-present/, 'the same run: the same event')
  const s = status(reg, f); assert.equal(s.code, 0); assert.match(s.out, /complete/)
  const rows = readRecords(reg); assert.deepEqual(rows.map(x => x.record.kind).sort(), ['attempt', 'build', 'install'])
  assert.deepEqual(validateSet(rows.map(x => x.record), rows.map(x => x.file)), [], 'valid with no other registry and no network')
  assert.equal(tree(), before, 'the git tree is unchanged')
})

test('a first success followed by an attempt that fails: the old success is NOT a proof for the new attempt (history and current are separate)', () => {
  const { reg, f } = fresh()
  begin(reg, f, 'A'); done(reg, f, 'A'); assert.equal(status(reg, f).code, 0)
  begin(reg, f, 'B')                                              // a new attempt, interrupted before any install event
  const s = status(reg, f); assert.equal(s.code, 1); assert.match(s.out, /attempt-unfinished/); assert.match(s.out, /current attempt: B attempt-unfinished/)
  assert.match(s.out, /A [\dT:Z-]+ complete/, 'the history keeps A as it was')
})

test('an attempt that stops after the installation but before the final record: unfinished; a regularisation naming THAT attempt completes it, marked as a declaration', () => {
  const { reg, f } = fresh()
  begin(reg, f, 'A'); done(reg, f, 'A'); begin(reg, f, 'B')
  assert.match(run(reg, 'regularise', f, ...OK, '--basis', 'x').stderr, /--run/, 'without the attempt it concerns, refused')
  assert.match(run(reg, 'regularise', f, ...OK, '--run', 'nope', '--basis', 'x').stderr, /never begun/)
  assert.equal(status(reg, f).code, 1, 'neither refusal changed anything')
  const r = run(reg, 'regularise', f, ...OK, '--run', 'B', '--basis', 'extension list read by hand, data folder compared by hand'); assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /declared by a person/)
  const s = status(reg, f); assert.equal(s.code, 0); assert.match(s.out, /current attempt: B complete \(declared by a person\)/)
  const rec = readRecords(reg).map(x => x.record).find(x => x.kind === 'install' && x.notes.run === 'B')
  assert.equal(rec.notes.origin, 'regularisation'); assert.equal(rec.userData.source, 'declared'); assert.match(rec.notes.basis, /by hand/)
  assert.equal(readRecords(reg).map(x => x.record).filter(x => x.kind === 'install' && x.notes.run === 'A')[0].userData.source, 'automated-fingerprint', 'the automated record of A is untouched')
})

test('a version number alone never declares the data unchanged: a regularisation may say unverified, and that is not complete; changed is a finding', () => {
  const { reg, f } = fresh(); begin(reg, f, 'A')
  assert.match(run(reg, 'regularise', f, '--installed-version', '1.2.3', '--client', 'c', '--run', 'A', '--basis', 'b').stderr, /give the/, 'the data judgement must be stated')
  assert.match(done(reg, f, 'A', 'unverified').stderr, /unchanged or changed/, 'the script never writes unverified')
  const r = run(reg, 'regularise', f, '--installed-version', '1.2.3', '--client', 'c', '--user-data', 'unverified', '--run', 'A', '--basis', 'only the version was read'); assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /NOT VERIFIED/)
  let s = status(reg, f); assert.equal(s.code, 1); assert.match(s.out, /data-unverified/)
  run(reg, 'regularise', f, '--installed-version', '1.2.3', '--client', 'c', '--user-data', 'changed', '--run', 'A', '--basis', 'compared by hand: a file differs')
  s = status(reg, f); assert.equal(s.code, 1); assert.match(s.out, /data-changed/, 'a later finding of change is not hidden by the earlier declaration')
})

test('a user-data change found by the script is kept as a finding and never makes the delivery complete', () => {
  const { reg, f } = fresh(); begin(reg, f, 'A')
  const r = done(reg, f, 'A', 'changed'); assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /CHANGED/)
  const s = status(reg, f); assert.equal(s.code, 1); assert.match(s.out, /data-changed/)
})

test('two successful installations of the same artifact are two attempts and two records, each its own; a repeated call of one run is not a second installation', () => {
  const { reg, f } = fresh()
  begin(reg, f, 'run-A'); done(reg, f, 'run-A'); done(reg, f, 'run-A')
  begin(reg, f, 'run-B'); assert.match(done(reg, f, 'run-B').stdout, /written/)
  const st = stateOf(reg, archiveSha256(vsixBytes())); assert.equal(st.installs.length, 2); assert.equal(st.attempts.length, 2)
  assert.equal(status(reg, f).code, 0); assert.match(status(reg, f).out, /run-A [\dT:Z-]+ complete; run-B [\dT:Z-]+ complete/)
  assert.match(run(reg, 'install', f, ...OK).stderr, /--run/, 'a script call without a run key is refused')
})

test('the state is computed per attempt: the current one is the latest attempt; ties go to the worse; unfinished beats every older success', () => {
  const att = (run, n) => ({ kind: 'attempt', run, createdAt: at(n) }), ins = (run, n, unchanged, source = 'automated-fingerprint') => ({ kind: 'install', createdAt: at(n, 1000), notes: { run }, userData: { unchanged, source } })
  const st = (attempts, installs, problems = []) => ({ build: {}, attempts, installs, problems })
  assert.equal(deliveryState({ build: null, attempts: [], installs: [], problems: [] }).state, 'none')
  assert.equal(deliveryState(st([], [])).state, 'build-recorded')
  assert.equal(deliveryState(st([att('A', 0)], [])).state, 'attempt-unfinished')
  assert.equal(deliveryState(st([att('A', 0)], [ins('A', 0, true)])).state, 'complete')
  assert.equal(deliveryState(st([att('A', 0), att('B', 10)], [ins('A', 0, true)])).state, 'attempt-unfinished', 'an old success is no proof for a newer attempt')
  assert.equal(deliveryState(st([att('A', 0), att('B', 10)], [ins('A', 0, true), ins('B', 10, false)])).state, 'data-changed')
  assert.equal(deliveryState(st([att('A', 0), att('B', 10)], [ins('A', 0, false), ins('B', 10, true)])).state, 'complete', 'a later verified attempt supersedes an earlier failure, which stays in the history')
  assert.deepEqual(deliveryState(st([att('A', 0), att('B', 10)], [ins('A', 0, false), ins('B', 10, true)])).history.map(h => h.outcome), ['data-changed', 'complete'])
  assert.equal(deliveryState(st([att('A', 0), att('B', 0)], [ins('A', 0, true)])).state, 'attempt-unfinished', 'same second: the worse one is current')
  assert.equal(deliveryState(st([att('A', 0)], [ins('A', 0, true), ins('A', 5, false, 'declared')])).state, 'data-changed', 'within a run the latest event decides')
  assert.equal(deliveryState(st([att('A', 0)], [ins('A', 0, null, 'declared')])).state, 'data-unverified')
  assert.equal(deliveryState(st([], [ins('legacy', 0, true)])).state, 'complete', 'no attempt record at all: the latest install event (older registries)')
  assert.equal(deliveryState(st([att('A', 0)], [ins('A', 0, true)], ['x'])).state, 'incomplete', 'an unsound registry claims nothing')
})

test('failures: dirty build, missing build record, wrong version, bad arguments, registry inside the repository; nothing is written', () => {
  const reg = join(tmp(), 'reg'), f = join(tmp(), 'a.vsix'), dirty = join(tmp(), 'd.vsix')
  writeFileSync(f, vsixBytes()); writeFileSync(dirty, vsixBytes({ dirty: true }))
  assert.equal(run(reg, 'build', dirty).status, 1); assert.ok(!existsSync(reg), 'a refused dirty build creates nothing')
  assert.match(begin(reg, f, 'r').stderr, /no build record/); assert.match(done(reg, f, 'r').stderr, /no build record/)
  run(reg, 'build', f); begin(reg, f, 'r')
  assert.match(run(reg, 'install', f, '--installed-version', '1.2.4', '--client', 'c', '--user-data', 'unchanged', '--run', 'r').stderr, /differs from the build/)
  assert.match(run(reg, 'install', f, '--installed-version', '1.2.3', '--client', 'c', '--run', 'r').stderr, /give the/)
  assert.match(run(reg, 'install', f, '--installed-version', '1.2.3', '--client', 'c', '--user-data', 'maybe', '--run', 'r').stderr, /give the/)
  assert.equal(run(reg, 'build', join(tmp(), 'missing.vsix')).status, 1)
  assert.deepEqual(readdirSync(reg).map(n => n.split('-')[0]).sort(), ['attempt', 'build'], 'only the build and the attempt exist')
  const inRepo = run(join(ROOT, 'deliveries'), 'where'); assert.equal(inRepo.status, 1); assert.match(inRepo.stderr, /inside/)
})

test('an already unsound registry is refused BEFORE anything is added, by build, begin, install and regularise', () => {
  const { reg, f } = fresh(), g = join(tmp(), 'b.vsix'); writeFileSync(g, vsixBytes({ commit: 'c'.repeat(40) }))
  begin(reg, f, 'r1'); done(reg, f, 'r1')
  writeFileSync(join(reg, 'build-0000000000000000.json'), '{"not":"a record"}\n')       // a corrupt record of another archive
  const names = readdirSync(reg).sort()
  for (const args of [['build', g], ['begin', f, '--run', 'r2'], ['install', f, ...OK, '--run', 'r1'], ['regularise', f, ...OK, '--run', 'r1', '--basis', 'b']]) {
    const r = run(reg, ...args); assert.equal(r.status, 1, args[0]); assert.match(r.stderr, /not sound, nothing written/, args[0])
  }
  assert.deepEqual(readdirSync(reg).sort(), names, 'nothing was added')
})

test('interruption and resumption: the state comes from the registry; a corrupt record stops everything', () => {
  const { reg, f } = fresh(); begin(reg, f, 'r1')                // "interrupted" after the attempt began
  const s = stateOf(reg, archiveSha256(vsixBytes())); assert.ok(s.build); assert.equal(s.installs.length, 0); assert.equal(s.attempts.length, 1)
  assert.equal(run(reg, 'regularise', f, ...OK, '--run', 'r1', '--basis', 'verified elsewhere').status, 0, 'regularisation: no rebuild, no reinstall')
  const bad = join(reg, readdirSync(reg).find(n => n.startsWith('build-'))); writeFileSync(bad, '{"not":"a record"}\n')
  const r = run(reg, 'build', f); assert.equal(r.status, 1); assert.match(r.stderr, /not sound/)
})

test('paths: a name that merely starts with two dots is not a parent; a folder, its descendants and its ancestors are all refused; links are followed', () => {
  assert.equal(isInside('/a/..example', '/a'), true); assert.equal(isInside('/a/..example/x', '/a/..example'), true)
  assert.equal(isInside('/a/b', '/a'), true); assert.equal(isInside('/a', '/a'), true); assert.equal(isInside('/a', '/a/b'), false); assert.equal(isInside('/ab', '/a'), false)
  const base = tmp(), data = join(base, 'data'), odd = join(base, '..example'); mkdirSync(data); mkdirSync(odd)
  assert.doesNotThrow(() => assertOutside(odd, [data]), 'a sibling called ..example is outside')
  assert.doesNotThrow(() => assertOutside(join(base, 'registry'), [data]))
  assert.throws(() => assertOutside(data, [data]), /inside/); assert.throws(() => assertOutside(join(data, 'a', 'b'), [data]), /inside/); assert.throws(() => assertOutside(base, [data]), /contains/)
  symlinkSync(data, join(base, 'link')); assert.throws(() => assertOutside(join(base, 'link', 'x'), [data]), /inside/)
})

test('the registry refuses every root of the user-data check (one shared definition), their descendants and their ancestors', () => {
  const { roots } = userDataScope()
  assert.ok(roots.length >= 4 && roots.some(r => r.includes('.config')) && roots.some(r => r.includes('globalStorage')), 'the real scope: engine data, old config folders, VS Code stores')
  for (const r of roots) { assert.throws(() => assertOutside(r, roots), /inside/); assert.throws(() => assertOutside(join(r, 'sub'), roots), /inside/) }
  assert.throws(() => assertOutside(join(roots[0], '..'), roots), /contains/)
  const reg = run(roots[0], 'where'); assert.equal(reg.status, 1); assert.match(reg.stderr, /inside|contains/, 'the command itself refuses it')
  assert.match(readFileSync(join(ROOT, 'scripts/user-data.mjs'), 'utf8'), /userDataScope/, 'the check uses the same definition')
})

test('permissions: new folders 0700 and files 0600; an existing folder is not changed, only reported; nothing is claimed on Windows', { skip: process.platform === 'win32' }, () => {
  const base = tmp(), reg = join(base, 'a', 'reg'), f = join(base, 'x.vsix'); writeFileSync(f, vsixBytes())
  run(reg, 'build', f)
  assert.equal(statSync(reg).mode & 0o777, 0o700, 'owner-only folder')
  assert.equal(statSync(reg).mode & 0o077, 0); assert.equal(statSync(join(base, 'a')).mode & 0o077, 0)
  for (const n of readdirSync(reg)) assert.equal(statSync(join(reg, n)).mode & 0o777, 0o600, n)
  const old = join(base, 'old'); mkdirSync(old, { mode: 0o755 }); chmodSync(old, 0o755)
  const r = run(old, 'build', f); assert.equal(r.status, 0, r.stderr); assert.match(r.stderr, /already exists with mode 755/)
  assert.equal(statSync(old).mode & 0o777, 0o755, 'an existing folder keeps its mode')
})

test('deliver.sh: record steps in the order of the procedure, a failure of step 3 stops before the installation, and nothing is committed, pushed or published', () => {
  const sh = readFileSync(join(ROOT, 'scripts/deliver.sh'), 'utf8')
  const at = s => { const i = sh.indexOf(s); assert.ok(i >= 0, s); return i }
  assert.ok(at('test-package.mjs') < at('deliver-record.mjs build'))
  assert.ok(at('deliver-record.mjs build') < at('scripts/user-data.mjs > "$TMP/before"'))
  assert.ok(at('deliver-record.mjs build') < at('deliver-record.mjs begin'))
  assert.ok(at('deliver-record.mjs begin') < at('code --install-extension'))
  assert.ok(at('diff "$TMP/before"') < at('deliver-record.mjs install'))
    assert.match(sh, /INCOMPLETE[^\n]*not uninstalled/)
  assert.doesNotMatch(sh.replace(/#[^\n]*/g, ''), /git (commit|push|tag)|vsce publish|gh |--uninstall-extension/)
})

test('the registries are not in the package: the VSIX takes only a listed set of tracked paths', () => {
  const pkg = readFileSync(join(ROOT, 'scripts/package-marketplace.sh'), 'utf8')
  const list = pkg.match(/git ls-files -z ([^\\\n]+)/)[1].trim().split(/\s+/)
  assert.deepEqual(list, ['package.json', 'LICENSE', 'core', 'strategies', 'adapters', 'app'])
  assert.ok(!list.some(p => /scripts|deliver/.test(p)))
})
