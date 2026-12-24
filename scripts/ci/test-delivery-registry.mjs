// The local delivery registry (scripts/delivery/registry.mjs, deliver-record.mjs): location, idempotent writes, per-step records, failures, resumption, regularisation. Fake HOME and registries, fake archives,
// nothing real is built, installed, committed, pushed or published. The repository tree is checked unchanged.
import './core/isolate.mjs'
import test from 'node:test'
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
const tmp = () => mkdtempSync(join(tmpdir(), 'myrmind-registry-test-'))
const SCRIPT = new URL('../delivery/deliver-record.mjs', import.meta.url).pathname
const ROOT = new URL('../..', import.meta.url).pathname
const run = (reg, ...a) => spawnSync('node', ['--no-warnings', SCRIPT, ...a], { encoding: 'utf8', env: { ...process.env, [OVERRIDE_VARIABLE]: reg } })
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
const install = (reg, f, run = 'r1', ...more) => run(reg, 'install', f, ...OK, '--run', run, ...more)

test('step by step: build record, install record, status; the registry validates alone and the tree is unchanged', () => {
  const before = tree(), reg = join(tmp(), 'reg'), f = join(tmp(), 'curia-1.2.3.vsix'); writeFileSync(f, vsixBytes())
  assert.equal(run(reg, 'status', f).status, 1, 'nothing yet: not complete')
  let r = run(reg, 'build', f); assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /build record: written/)
  r = run(reg, 'status', f); assert.equal(r.status, 1, 'build only: not complete'); assert.match(r.stdout, /build-recorded/)
  r = run(reg, 'build', f); assert.match(r.stdout, /build record: already-present/, 'a repeated build step reuses the record')
  r = run(reg, 'install', f, ...OK, '--run', 'r1'); assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /install record: written/)
  r = run(reg, 'install', f, ...OK, '--run', 'r1'); assert.match(r.stdout, /already-present/, 'the same run: the same event')
  r = run(reg, 'status', f); assert.equal(r.status, 0); assert.match(r.stdout, /complete/)
  const rows = readRecords(reg); assert.deepEqual(rows.map(x => x.record.kind).sort(), ['build', 'install'])
  assert.deepEqual(validateSet(rows.map(x => x.record), rows.map(x => x.file)), [], 'valid with no other registry and no network')
  assert.equal(tree(), before, 'the git tree is unchanged')
})

test('two real installations of the same artifact are two records, even with the same version, client and result; the same run reused is one', () => {
  const reg = join(tmp(), 'reg'), f = join(tmp(), 'a.vsix'); writeFileSync(f, vsixBytes()); run(reg, 'build', f)
  run(reg, 'install', f, ...OK, '--run', 'run-A'); run(reg, 'install', f, ...OK, '--run', 'run-A')
  const second = run(reg, 'install', f, ...OK, '--run', 'run-B'); assert.match(second.stdout, /written/)
  assert.equal(stateOf(reg, archiveSha256(vsixBytes())).installs.length, 2)
  assert.match(run(reg, 'install', f, ...OK).stderr, /--run/, 'a script call without a run key is refused')
})

test('the latest install event decides: an old success never hides a later failure; a later verified installation supersedes an earlier failure (kept in the history)', () => {
  const sha = 'a'.repeat(64), ev = (at, unchanged) => ({ createdAt: at, userData: { unchanged } })
  const st = installs => ({ build: {}, installs, problems: [] })
  assert.equal(deliveryState({ build: null, installs: [], problems: [] }).state, 'none')
  assert.equal(deliveryState(st([])).state, 'build-recorded')
  assert.equal(deliveryState(st([ev('2026-12-24T10:00:00Z', true)])).state, 'complete')
  assert.equal(deliveryState(st([ev('2026-12-24T10:00:00Z', true), ev('2026-12-24T11:00:00Z', false)])).state, 'data-changed')
  assert.equal(deliveryState(st([ev('2026-12-24T10:00:00Z', false), ev('2026-12-24T11:00:00Z', true)])).state, 'complete')
  assert.equal(deliveryState(st([ev('2026-12-24T10:00:00Z', true), ev('2026-12-24T10:00:00Z', false)])).state, 'data-changed', 'same second: the failure wins')
  assert.equal(deliveryState(st([ev('2026-12-24T10:00:00Z', false), ev('2026-12-24T10:00:00Z', true)])).state, 'data-changed')
  assert.equal(deliveryState({ build: {}, installs: [ev('2026-12-24T10:00:00Z', true)], problems: ['x'] }).state, 'incomplete', 'an unsound registry claims nothing')
})

test('a user-data change is recorded as a finding and never makes the delivery complete', () => {
  const reg = join(tmp(), 'reg'), f = join(tmp(), 'a.vsix'); writeFileSync(f, vsixBytes()); run(reg, 'build', f)
  const r = run(reg, 'install', f, '--installed-version', '1.2.3', '--client', 'code 1.0', '--user-data', 'changed', '--run', 'r1'); assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /CHANGED/)
  const s = run(reg, 'status', f); assert.equal(s.status, 1); assert.match(s.stdout, /data-changed/)
})

test('regularisation: a declaration by a person with its basis, marked as such; it builds and installs nothing and needs the build record', () => {
  const reg = join(tmp(), 'reg'), f = join(tmp(), 'a.vsix'); writeFileSync(f, vsixBytes())
  assert.match(run(reg, 'regularise', f, ...OK, '--basis', 'x').stderr, /no build record/)
  run(reg, 'build', f)
  assert.match(run(reg, 'regularise', f, ...OK).stderr, /--basis/)
  const r = run(reg, 'regularise', f, ...OK, '--basis', 'installed by hand on 2026-12-24, version read in the extensions list'); assert.equal(r.status, 0, r.stderr)
  const rec = readRecords(reg).map(x => x.record).find(x => x.kind === 'install')
  assert.equal(rec.notes.origin, 'regularisation'); assert.match(rec.notes.basis, /installed by hand/)
  assert.equal(run(reg, 'status', f).status, 0)
})

test('failures: dirty build, missing build record, wrong version, bad arguments, registry inside the repository; nothing is written', () => {
  const reg = join(tmp(), 'reg'), f = join(tmp(), 'a.vsix'), dirty = join(tmp(), 'd.vsix')
  writeFileSync(f, vsixBytes()); writeFileSync(dirty, vsixBytes({ dirty: true }))
  assert.equal(run(reg, 'build', dirty).status, 1); assert.ok(!existsSync(reg), 'a refused dirty build creates nothing')
  assert.match(run(reg, 'install', f, ...OK, '--run', 'r').stderr, /no build record/)
  run(reg, 'build', f)
  assert.match(run(reg, 'install', f, '--installed-version', '1.2.4', '--client', 'c', '--user-data', 'unchanged', '--run', 'r').stderr, /differs from the build/)
  assert.match(run(reg, 'install', f, '--installed-version', '1.2.3', '--client', 'c', '--run', 'r').stderr, /give the/)
  assert.match(run(reg, 'install', f, '--installed-version', '1.2.3', '--client', 'c', '--user-data', 'maybe', '--run', 'r').stderr, /give the/)
  assert.equal(run(reg, 'build', join(tmp(), 'missing.vsix')).status, 1)
  assert.equal(readdirSync(reg).length, 1, 'only the build record exists')
  const inRepo = run(join(ROOT, 'deliveries'), 'where'); assert.equal(inRepo.status, 1); assert.match(inRepo.stderr, /inside/)
})

test('an already unsound registry is refused BEFORE anything is added, by build and by install', () => {
  const reg = join(tmp(), 'reg'), f = join(tmp(), 'a.vsix'), g = join(tmp(), 'b.vsix'); writeFileSync(f, vsixBytes()); writeFileSync(g, vsixBytes({ commit: 'c'.repeat(40) }))
  run(reg, 'build', f); run(reg, 'install', f, ...OK, '--run', 'r1')
  writeFileSync(join(reg, 'build-0000000000000000.json'), '{"not":"a record"}\n')       // a corrupt record of another archive
  const names = readdirSync(reg).sort()
  for (const args of [['build', g], ['install', f, ...OK, '--run', 'r2'], ['regularise', f, ...OK, '--basis', 'b']]) {
    const r = run(reg, ...args); assert.equal(r.status, 1, args[0]); assert.match(r.stderr, /not sound, nothing written/, args[0])
  }
  assert.deepEqual(readdirSync(reg).sort(), names, 'nothing was added')
})

test('interruption and resumption: the state comes from the registry; a corrupt record stops everything', () => {
  const reg = join(tmp(), 'reg'), f = join(tmp(), 'a.vsix'); writeFileSync(f, vsixBytes())
  run(reg, 'build', f)                                           // "interrupted" after step 3
  const s = stateOf(reg, archiveSha256(vsixBytes())); assert.ok(s.build); assert.equal(s.installs.length, 0)
  assert.equal(run(reg, 'regularise', f, ...OK, '--basis', 'verified elsewhere').status, 0, 'regularisation: no rebuild, no reinstall')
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
  assert.ok(at('code --install-extension') > at('deliver-record.mjs build'))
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
