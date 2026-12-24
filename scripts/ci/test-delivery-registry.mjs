// The local delivery registry (scripts/delivery/registry.mjs, deliver-record.mjs): location, idempotent writes, per-step records, failures, resumption, regularisation. Fake HOME and registries, fake archives,
// nothing real is built, installed, committed, pushed or published. The repository tree is checked unchanged.
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { deflateRawSync, crc32 } from 'node:zlib'
import { mkdtempSync, writeFileSync, readFileSync, readdirSync, existsSync, mkdirSync, symlinkSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { resolveRegistry, assertOutside, putRecord, stateOf, OVERRIDE_VARIABLE } from '../delivery/registry.mjs'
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

test('the registry is refused inside the repository, inside the user-data scope, or around them (symlinks resolved)', () => {
  const base = tmp(), data = join(base, 'data'); mkdirSync(data)
  assert.doesNotThrow(() => assertOutside(join(base, 'deliveries'), [ROOT, data]))
  assert.throws(() => assertOutside(join(ROOT, 'deliveries'), [ROOT, data]), /inside/)
  assert.throws(() => assertOutside(join(data, 'sub'), [ROOT, data]), /inside/)
  assert.throws(() => assertOutside(base, [ROOT, data]), /contains/)
  symlinkSync(data, join(base, 'link')); assert.throws(() => assertOutside(join(base, 'link', 'x'), [data]), /inside/)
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

test('step by step: build record, install record, status; the registry validates alone and the tree is unchanged', () => {
  const before = tree(), reg = join(tmp(), 'reg'), f = join(tmp(), 'curia-1.2.3.vsix'); writeFileSync(f, vsixBytes())
  assert.equal(run(reg, 'status', f).status, 1, 'nothing yet: not complete')
  let r = run(reg, 'build', f); assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /build record: written/)
  assert.equal(run(reg, 'status', f).status, 1, 'build only: not complete')
  r = run(reg, 'build', f); assert.match(r.stdout, /build record: already-present/, 'a repeated build step reuses the record')
  r = run(reg, 'install', f, '--installed-version', '1.2.3', '--client', 'code 1.0', '--user-data', 'unchanged'); assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /install record: written/)
  r = run(reg, 'install', f, '--installed-version', '1.2.3', '--client', 'code 1.0', '--user-data', 'unchanged'); assert.match(r.stdout, /already-present/)
  assert.equal(run(reg, 'status', f).status, 0, 'complete')
  const rows = readRecords(reg); assert.deepEqual(rows.map(x => x.record.kind).sort(), ['build', 'install'])
  assert.deepEqual(validateSet(rows.map(x => x.record), rows.map(x => x.file)), [], 'valid with no other registry and no network')
  assert.equal(tree(), before, 'the git tree is unchanged')
})

test('failures: dirty build, missing build record, wrong version, bad arguments, registry inside the repository; nothing is written', () => {
  const reg = join(tmp(), 'reg'), f = join(tmp(), 'a.vsix'), dirty = join(tmp(), 'd.vsix')
  writeFileSync(f, vsixBytes()); writeFileSync(dirty, vsixBytes({ dirty: true }))
  assert.equal(run(reg, 'build', dirty).status, 1); assert.ok(!existsSync(reg), 'a refused dirty build creates nothing')
  const ok = ['--installed-version', '1.2.3', '--client', 'c', '--user-data', 'unchanged']
  assert.match(run(reg, 'install', f, ...ok).stderr, /no build record/)
  run(reg, 'build', f)
  assert.match(run(reg, 'install', f, '--installed-version', '1.2.4', '--client', 'c', '--user-data', 'unchanged').stderr, /differs from the build/)
  assert.match(run(reg, 'install', f, '--installed-version', '1.2.3', '--client', 'c').stderr, /give the/)
  assert.match(run(reg, 'install', f, '--installed-version', '1.2.3', '--client', 'c', '--user-data', 'maybe').stderr, /give the/)
  assert.equal(run(reg, 'build', join(tmp(), 'missing.vsix')).status, 1)
  assert.equal(readdirSync(reg).length, 1, 'only the build record exists')
  const inRepo = run(join(ROOT, 'deliveries'), 'where'); assert.equal(inRepo.status, 1); assert.match(inRepo.stderr, /inside/)
})

test('a user-data change is recorded as such, not hidden; a different install event is a different record', () => {
  const reg = join(tmp(), 'reg'), f = join(tmp(), 'a.vsix'); writeFileSync(f, vsixBytes()); run(reg, 'build', f)
  run(reg, 'install', f, '--installed-version', '1.2.3', '--client', 'c', '--user-data', 'unchanged')
  const r = run(reg, 'install', f, '--installed-version', '1.2.3', '--client', 'c', '--user-data', 'changed'); assert.match(r.stdout, /written/)
  assert.deepEqual(stateOf(reg, archiveSha256(vsixBytes())).installs.map(i => i.userData.unchanged).sort(), [false, true])
})

test('interruption and resumption: the state comes from the registry; a corrupt record stops everything', () => {
  const reg = join(tmp(), 'reg'), f = join(tmp(), 'a.vsix'); writeFileSync(f, vsixBytes())
  run(reg, 'build', f)                                           // "interrupted" after step 3
  const s = stateOf(reg, archiveSha256(vsixBytes())); assert.ok(s.build); assert.equal(s.installs.length, 0)
  assert.equal(run(reg, 'install', f, '--installed-version', '1.2.3', '--client', 'c', '--user-data', 'unchanged').status, 0, 'regularisation: no rebuild, no reinstall')
  const bad = join(reg, readdirSync(reg).find(n => n.startsWith('build-'))); writeFileSync(bad, '{"not":"a record"}\n')
  const r = run(reg, 'build', f); assert.equal(r.status, 1); assert.match(r.stderr, /problems|not sound|nothing written/)
})

test('deliver.sh: record steps in the order of the procedure, a failure of step 3 stops before the installation, and nothing is committed, pushed or published', () => {
  const sh = readFileSync(join(ROOT, 'scripts/deliver.sh'), 'utf8')
  const at = s => { const i = sh.indexOf(s); assert.ok(i >= 0, s); return i }
  assert.ok(at('test-package.mjs') < at('deliver-record.mjs build'))
  assert.ok(at('deliver-record.mjs build') < at('scripts/user-data.mjs > "$TMP/before"'))
  assert.ok(at('code --install-extension') > at('deliver-record.mjs build'))
  assert.ok(at('diff "$TMP/before"') < at('deliver-record.mjs install'))
  assert.match(sh, /deliver-record\.mjs build[^\n]*\|\| \{[^}]*step 3 failed[^}]*exit 1/)
  assert.match(sh, /INCOMPLETE[^\n]*not uninstalled/)
  assert.doesNotMatch(sh.replace(/#[^\n]*/g, ''), /git (commit|push|tag)|vsce publish|gh |--uninstall-extension/)
})

test('the registries are not in the package: the VSIX takes only a listed set of tracked paths', () => {
  const pkg = readFileSync(join(ROOT, 'scripts/package-marketplace.sh'), 'utf8')
  const list = pkg.match(/git ls-files -z ([^\\\n]+)/)[1].trim().split(/\s+/)
  assert.deepEqual(list, ['package.json', 'LICENSE', 'core', 'strategies', 'adapters', 'app'])
  assert.ok(!list.some(p => /scripts|deliver/.test(p)))
})
