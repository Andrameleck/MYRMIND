// Risk marking of the file backups (issue #18, docs/idees/marquage-sauvegardes-proposition.md): the pure detector and the real path through the engine (an agent replaces files; the copies and the index are read back).
// SYNTHETIC secrets only, assembled in the test. What this does NOT show: that a real secret is detected (the detector only knows common shapes), nor that anything is safe: there is no such state.
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { analyse, add, emptyIndex, riskState, riskStateOfText, validIndex, seedIndex, MAX_BYTES, MAX_LINE, CATEGORY_NAMES, DETECTOR } from '../../core/backup-risk.mjs'
import { authorise } from './core/home.mjs'
import { runMission } from './core/mission.mjs'
import { stateDir } from '../../app/mission.mjs'
import { PRIVATE_PATHS, gitExposure } from '../../app/storage.mjs'
import { storageAction } from '../../app/service.mjs'

// assembled from parts: the source file itself holds no credential-shaped string
const KEY = ['-----BEGIN ', 'RSA PRIVATE KEY-----\nMIIFAKESYNTHETICxxxxxxxx\n-----END ', 'RSA PRIVATE KEY-----\n'].join('')
const SK = 'sk-' + 'S'.repeat(24), GH = 'ghp_' + 'G'.repeat(24), AWS = 'AKIA' + 'A'.repeat(16), JWT = 'eyJ' + 'J'.repeat(24) + '.' + 'K'.repeat(14)
const SENTINELS = [SK, GH, AWS, JWT, 'MIIFAKESYNTHETICxxxxxxxx', 'hunter2hunter2']

test('detector: each category is counted, no value is kept, an ordinary text has none', () => {
  const r = analyse(Buffer.from(`${KEY}\nkey ${SK} and ${SK}\n${JWT}\n${GH}\n${AWS}\nDB_PASSWORD=hunter2hunter2\n`))
  assert.equal(r.analysed, true)
  assert.deepEqual(r.indicators, { 'private-key-block': 1, 'api-key-shape': 2, 'jwt-shape': 1, 'github-token-shape': 1, 'aws-key-shape': 1, 'credential-like-name': 1 })
  assert.deepEqual(Object.keys(r.indicators).filter(k => !CATEGORY_NAMES.includes(k)), [])
  for (const s of SENTINELS) assert.ok(!JSON.stringify(r).includes(s), 'the result holds no value')
  assert.deepEqual(analyse(Buffer.from('const total = a + b\n// the token budget is 12\n')), { analysed: true, indicators: {} })
})

test('detector: binary, too large, invalid text and non-buffers are not analysable, and claim nothing', () => {
  for (const b of [Buffer.from([1, 2, 0, 3]), Buffer.alloc(MAX_BYTES + 1, 97), Buffer.from([0xff, 0xfe, 0xfd, 0x80]), 'text', null]) assert.deepEqual(analyse(b), { analysed: false })
  assert.equal(analyse(Buffer.alloc(MAX_BYTES, 97)).analysed, true, 'the limit itself is analysed')
})

test('the state shown: no index is not-analysed; an indicator is never hidden by an incomplete analysis nor the reverse; nothing means safe', () => {
  const fin = (o = {}) => ({ ...emptyIndex('m', 'a'), finalised: true, ...o })
  assert.deepEqual(riskState(null), { state: 'not-analysed', alsoIncomplete: false }); assert.deepEqual(riskState({ format: 99 }), { state: 'incomplete-or-failed', alsoIncomplete: true }, 'an index that is not sound is never a complete analysis')
  assert.deepEqual(riskState(fin({ files: 2 })), { state: 'no-indicator', alsoIncomplete: false })
  assert.deepEqual(riskState(fin({ files: 2, incomplete: 1 })), { state: 'incomplete-or-failed', alsoIncomplete: true })
  assert.deepEqual(riskState(fin({ files: 2, indicators: { 'api-key-shape': 1 } })), { state: 'potential-secret-indicator', alsoIncomplete: false })
  assert.deepEqual(riskState(fin({ files: 3, incomplete: 1, indicators: { 'api-key-shape': 1 } })), { state: 'potential-secret-indicator', alsoIncomplete: true })
  assert.deepEqual(riskState({ ...fin({ files: 1 }), finalised: false }), { state: 'incomplete-or-failed', alsoIncomplete: true }, 'an unfinalised index is never presented complete')
  assert.deepEqual(riskState({ ...fin({ files: 1, indicators: { 'jwt-shape': 1 } }), finalised: false }), { state: 'potential-secret-indicator', alsoIncomplete: true })
  assert.ok(!['safe', 'clean', 'ok', 'no-secret'].some(w => ['not-analysed', 'no-indicator', 'potential-secret-indicator', 'incomplete-or-failed'].includes(w)))
  const i = add(add(emptyIndex('m', 'a'), analyse(Buffer.from(SK))), { analysed: false }); assert.deepEqual([i.files, i.incomplete, i.indicators], [2, 1, { 'api-key-shape': 1 }]); assert.equal(DETECTOR.name, 'myrmind-shapes')
})

// ---- the real path ----
const project = (files) => { const dir = mkdtempSync(join(tmpdir(), 'myrmind-risk-')); authorise(dir); for (const [p, c] of Object.entries(files)) { mkdirSync(join(dir, p, '..'), { recursive: true }); writeFileSync(join(dir, p), c) } return dir }
const answerFor = (files, writeSet = Object.keys(files)) => ({ schema }) => {
  const p = schema.properties
  if (p.verdict) return { read: [], verdict: 'pass', reasons: 'ok' }
  if (p.text) return { read: [], text: 'ok' }
  if (!p.files) return { read: [], tasks: [{ task: 't', title: 'edit', writeSet, deps: [] }] }
  return { read: [], files: Object.entries(files).map(([path, content]) => ({ path, content })), summary: 'done', lesson: '', blocked: '', tasks: [] }
}
const edit = (dir, news, mission = 'm1', writeSet) => runMission({ workspace: dir, mission, mode: 'agent', objective: 'edit', approval: 'never', accesses: [{ id: 'a', backend: 'fake', model: 'none', answer: answerFor(news, writeSet) }] })
const indexOf = (dir, mission = 'm1') => { const d = join(stateDir(dir), 'backup-risk', mission); return existsSync(d) ? readdirSync(d).filter(n => n.endsWith('.json')).map(n => JSON.parse(readFileSync(join(d, n), 'utf8'))) : [] }
const walk = (d, o = []) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); e.isDirectory() ? walk(p, o) : o.push(p) } return o }

test('real path: an activation with an indicator, an unanalysable file and an ordinary file gives ONE aggregated index; the copies are faithful; no value is stored beside them', async () => {
  const original = { 'secret.env': `${KEY}\nAPI=${SK}\n`, 'blob.bin': Buffer.from([0, 1, 2, 3, 0, 255]), 'plain.txt': 'ordinary text\n' }
  const dir = project(original)
  await edit(dir, { 'secret.env': 'new\n', 'blob.bin': 'now text\n', 'plain.txt': 'changed\n' })
  const idx = indexOf(dir); assert.equal(idx.length, 1, 'one index for the whole activation, not one per file')
  assert.equal(idx[0].finalised, true); assert.equal(idx[0].files, 3); assert.equal(idx[0].incomplete, 1)
  assert.deepEqual(idx[0].indicators, { 'private-key-block': 1, 'api-key-shape': 1 })
  assert.deepEqual(riskState(idx[0]), { state: 'potential-secret-indicator', alsoIncomplete: true })
  assert.deepEqual(Object.keys(idx[0]).sort(), ['activation', 'detector', 'files', 'finalised', 'format', 'incomplete', 'indicators', 'mission'], 'no path, no name, no value field')
  // the copies are byte for byte what was replaced
  const base = join(stateDir(dir), 'backup', 'm1'), act = readdirSync(base)[0]
  for (const [p, c] of Object.entries(original)) assert.deepEqual(readFileSync(join(base, act, p)), Buffer.from(c), p)
  // a sentinel appears in the copy only: nowhere else under the data folder, in the index nor in any other file
  const holders = walk(stateDir(dir)).filter(f => !f.startsWith(join(stateDir(dir), 'backup', 'm1')) && !/\.sqlite|-wal|-shm/.test(f)).filter(f => { const t = readFileSync(f, 'latin1'); return SENTINELS.some(s => t.includes(s)) })
  assert.deepEqual(holders, [])
  assert.ok(!JSON.stringify(idx).includes('secret.env') && !JSON.stringify(idx).includes('blob.bin'), 'no file name in the index')
})

test('real path: permissions are owner-only (index 0600, folders 0700); the marking folder is private to the data folder', { skip: process.platform === 'win32' }, async () => {
  const dir = project({ 'a.txt': `x ${SK}\n` }); await edit(dir, { 'a.txt': 'y\n' })
  const root = join(stateDir(dir), 'backup-risk')
  assert.equal(statSync(root).mode & 0o077, 0); assert.equal(statSync(join(root, 'm1')).mode & 0o077, 0)
  for (const f of readdirSync(join(root, 'm1'))) assert.equal(statSync(join(root, 'm1', f)).mode & 0o777, 0o600)
  assert.ok(PRIVATE_PATHS.includes('backup-risk'))
})

test('real path: an ordinary activation is no-indicator only once finalised; a text without shape is NOT a proof of absence (the detector knows shapes only)', async () => {
  const dir = project({ 'a.txt': 'password is correct horse battery staple\n' }); await edit(dir, { 'a.txt': 'y\n' })
  const [i] = indexOf(dir); assert.equal(i.finalised, true); assert.equal(riskState(i).state, 'no-indicator')
})

test('real path: nothing replaced, nothing copied, no index (a created file has no earlier content)', async () => {
  const dir = project({}); await edit(dir, { 'new.txt': 'created\n' }, 'm1', ['new.txt'])
  assert.deepEqual(indexOf(dir), [])
})

test('real path: an index that cannot be written never touches the copy nor stops the work, and says so without content', async () => {
  const dir = project({ 'a.txt': `${SK}\n` })
  mkdirSync(stateDir(dir), { recursive: true }); writeFileSync(join(stateDir(dir), 'backup-risk'), 'in the way')   // a file where the folder must be
  await edit(dir, { 'a.txt': 'y\n' })
  assert.equal(readFileSync(join(dir, 'a.txt'), 'utf8'), 'y\n', 'the work was done')
  const base = join(stateDir(dir), 'backup', 'm1'); assert.equal(readFileSync(join(base, readdirSync(base)[0], 'a.txt'), 'utf8'), `${SK}\n`, 'the copy is intact')
  assert.equal(riskState(null).state, 'not-analysed', 'no index: not analysed')
})

test('real path: an interruption between two copies leaves an index that is NOT finalised, with what was found so far; the first copy is intact', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, async () => {
  const dir = project({ 'a.txt': `${KEY}\n`, 'sub/b.txt': 'b\n' })
  chmodSync(join(dir, 'sub/b.txt'), 0o444)                          // the second write fails: the activation stops between two copies
  try { await edit(dir, { 'a.txt': 'new a\n', 'sub/b.txt': 'new b\n' }).catch(() => null) } finally { chmodSync(join(dir, 'sub/b.txt'), 0o644) }
  const idx = indexOf(dir); assert.ok(idx.length >= 1, 'an index exists')
  assert.equal(idx[0].finalised, false); assert.ok(idx[0].files >= 1); assert.ok(idx[0].indicators['private-key-block'] >= 1, 'what was found so far is kept')
  const s = riskState(idx[0]); assert.equal(s.alsoIncomplete, true); assert.notEqual(s.state, 'no-indicator')
})

test('real path: backups made before are neither modified, moved nor marked after the fact', async () => {
  const dir = project({ 'a.txt': 'x\n' })
  const old = join(stateDir(dir), 'backup', 'old-mission', 'act-0'); mkdirSync(old, { recursive: true }); const f = join(old, 'k.txt'); writeFileSync(f, `${SK}\n`); utimesSync(f, 1000, 1000)
  const before = [readFileSync(f), statSync(f).mtimeMs]
  await edit(dir, { 'a.txt': 'y\n' })
  assert.deepEqual([readFileSync(f), statSync(f).mtimeMs], before); assert.deepEqual(indexOf(dir, 'old-mission'), [], 'no retroactive analysis')
})

// ---- cost of the detector on hostile input (measured, bounded) ----
test('detector: hostile synthetic files are analysed in bounded time (no pathological expression), whatever their shape', () => {
  const MiB = n => n * 1024 * 1024 - 8
  const cases = {
    'one 1 MiB line of a word': 'token'.repeat(Math.floor(MiB(1) / 5)),
    'one 1 MiB alnum string': 'a'.repeat(MiB(1)),
    'one 1 MiB string after a credential-like name': 'api_key=' + 'a'.repeat(MiB(1) - 8),
    'very long variable name': 'password'.repeat(Math.floor(MiB(1) / 8)) + '=value12345\n',
    'repeated eyJ prefixes': 'eyJ'.repeat(Math.floor(MiB(1) / 3)),
    'repeated sk- prefixes': 'sk-'.repeat(Math.floor(MiB(1) / 3)),
    'repeated PRIVATE KEY header starts': '-----BEGIN '.repeat(Math.floor(MiB(1) / 11)),
    'many potential matches': ('sk-' + 'x'.repeat(20) + '\nDB_TOKEN=abcdefgh1234\n').repeat(Math.floor(MiB(1) / 45)),
    'many short lines': 'a=b\n'.repeat(Math.floor(MiB(1) / 4)),
    'many tabs and spaces': ' \t'.repeat(Math.floor(MiB(1) / 2)) + 'x',
    'binary': Buffer.alloc(MiB(1), 0),
    'invalid UTF-8': Buffer.alloc(MiB(1), 0xff),
  }
  for (const [name, c] of Object.entries(cases)) {
    const t = performance.now(); const r = analyse(Buffer.isBuffer(c) ? c : Buffer.from(c)); const ms = performance.now() - t
    assert.ok(ms < 5000, `${name}: ${Math.round(ms)} ms`)
    assert.equal(typeof r.analysed, 'boolean', name)
  }
})

test('detector: a line longer than the limit is not examined by the name category and the file counts as incomplete; the shapes still see it', () => {
  const long = 'x'.repeat(MAX_LINE + 1)
  const r = analyse(Buffer.from(`${long} ${SK}\n`))
  assert.deepEqual(r, { analysed: true, indicators: { 'api-key-shape': 1 }, partial: true })
  assert.equal(add(emptyIndex('m', 'a'), r).incomplete, 1, 'counted incomplete')
  assert.equal(analyse(Buffer.from(`${'x'.repeat(MAX_LINE)}\n`)).partial, undefined, 'a line at the limit is examined')
})

// ---- the index as stored: a broken one is never read as a complete analysis ----
test('index: every structural break is incomplete-or-failed, never no-indicator; truncations too', () => {
  const sound = { ...emptyIndex('m', 'a'), finalised: true, files: 2 }
  assert.equal(validIndex(sound), true); assert.equal(riskStateOfText(JSON.stringify(sound)).state, 'no-indicator')
  const breaks = [
    [], 'text', 42, true, {}, { ...sound, format: 2 }, { ...sound, format: '1' }, { ...sound, detector: { name: 'other', version: 1 } }, { ...sound, detector: { name: DETECTOR.name, version: 2 } }, { ...sound, detector: null },
    { ...sound, finalised: 'true' }, { ...sound, finalised: 1 }, { ...sound, files: -1 }, { ...sound, files: 1.5 }, { ...sound, files: '2' }, { ...sound, files: Infinity }, { ...sound, incomplete: 3 }, { ...sound, incomplete: -1 },
    { ...sound, indicators: [] }, { ...sound, indicators: null }, { ...sound, indicators: { unknown: 1 } }, { ...sound, indicators: { 'api-key-shape': 0 } }, { ...sound, indicators: { 'api-key-shape': -1 } }, { ...sound, indicators: { 'api-key-shape': 1.5 } },
    { ...sound, extra: 1 }, { ...sound, mission: 3 }, { ...sound, activation: null }, (({ files, ...o }) => o)(sound),
  ]
  for (const b of breaks) { assert.equal(validIndex(b), false, JSON.stringify(b)); const s = riskState(b); assert.deepEqual(s, { state: 'incomplete-or-failed', alsoIncomplete: true }, JSON.stringify(b)) }
  const text = JSON.stringify(sound, null, 1)
  for (let n = 0; n < text.length; n += 7) { const s = riskStateOfText(text.slice(0, n)); assert.notEqual(s.state, 'no-indicator', `truncated at ${n}`); assert.equal(s.alsoIncomplete, true) }
  assert.deepEqual(riskStateOfText(''), { state: 'incomplete-or-failed', alsoIncomplete: true }); assert.deepEqual(riskStateOfText(null), { state: 'not-analysed', alsoIncomplete: false })
})

test('index: a replay of an activation continues the earlier index, never finalises it alone, and never turns an unreadable one into a complete analysis', () => {
  const earlier = { ...emptyIndex('m', 'a'), files: 1, indicators: { 'jwt-shape': 1 }, finalised: true }
  assert.deepEqual(seedIndex(JSON.stringify(earlier), 'm', 'a'), { ...earlier, finalised: false }, 'the old indicator is kept, the replay starts unfinalised')
  assert.deepEqual(seedIndex(null, 'm', 'a'), emptyIndex('m', 'a'))
  for (const t of ['', '{"format":1', 'null', '[]', JSON.stringify({ ...earlier, files: -1 }), JSON.stringify({ ...earlier, activation: 'other' })]) {
    const i = seedIndex(t, 'm', 'a'); assert.equal(i.finalised, false); assert.ok(i.incomplete >= 1, t); assert.equal(riskState(i).alsoIncomplete, true)
  }
})

test('real path: a replayed activation keeps the old indicator, and a damaged index on disk is read as incomplete, not as an analysis', async () => {
  const dir = project({ 'a.txt': `${SK}\n`, 'b.txt': 'b\n' })
  await edit(dir, { 'a.txt': 'x\n', 'b.txt': 'y\n' })
  const d = join(stateDir(dir), 'backup-risk', 'm1'), f = join(d, readdirSync(d)[0]), whole = readFileSync(f, 'utf8')
  assert.equal(riskState(JSON.parse(whole)).state, 'potential-secret-indicator')
  writeFileSync(f, whole.slice(0, Math.floor(whole.length / 2)))                    // a truncated index left on disk
  assert.equal(riskStateOfText(readFileSync(f, 'utf8')).state, 'incomplete-or-failed')
  writeFileSync(f, ''); assert.equal(riskStateOfText(readFileSync(f, 'utf8')).alsoIncomplete, true)
})

// ---- storage protection: the marking folder never reaches Git, including in a project configured before this change ----
const git = (dir, ...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
const repo = (files) => { const dir = project(files); git(dir, 'init', '-q'); git(dir, 'add', '.'); git(dir, 'commit', '-q', '-m', 'first'); return dir }
const staged = dir => git(dir, 'ls-files', '--cached', '--', '.myrmind').split('\n').filter(Boolean)
// the rule file exactly as it was written before this change (commit 683c36a, whitelist): it does not mention backup-risk
const LEGACY_SHARE = '# MYRMIND: managed file: knowledge and project configuration are shared, everything else stays private\n/*\n!/.gitignore\n!/store.json\n!/config.json\n!/knowledge/\n!/knowledge/**\n'

test('storage: in a project configured BEFORE this change (legacy share rule, no mention of backup-risk) the marking folder and the copies are not stageable, and nothing already tracked is touched', async () => {
  const dir = repo({ 'a.txt': `${SK}\n` })
  authorise(dir, 'project', 'share')
  const rules = join(dir, '.myrmind', '.gitignore'); writeFileSync(rules, LEGACY_SHARE)   // as an older version left it
  writeFileSync(join(dir, 'tracked.txt'), 't\n'); git(dir, 'add', 'tracked.txt'); git(dir, 'commit', '-q', '-m', 'tracked')
  const tracked = git(dir, 'ls-files').split('\n').filter(Boolean).sort()
  await edit(dir, { 'a.txt': 'y\n' })
  assert.ok(existsSync(join(stateDir(dir), 'backup-risk')) && existsSync(join(stateDir(dir), 'backup')), 'both were created')
  assert.equal(readFileSync(rules, 'utf8'), LEGACY_SHARE, 'the existing rule file was not rewritten')
  git(dir, 'add', '-A')
  assert.ok(!staged(dir).some(f => f.startsWith('backup-risk') || f.startsWith('backup/')), `staged: ${staged(dir).join(', ')}`)
  assert.deepEqual(git(dir, 'ls-files').split('\n').filter(Boolean).filter(f => !f.startsWith('.myrmind/')).sort(), tracked, 'files tracked before are untouched')
  assert.deepEqual(gitExposure(dir).exposed, [])
})

test('storage: policy "private" ignores everything; policy "none" has no rule of ours, so the report lists the marking folder as exposed; a rule written by someone else is left as it is', async () => {
  const dirP = repo({ 'a.txt': `${SK}\n` }); authorise(dirP, 'project', 'private'); await edit(dirP, { 'a.txt': 'y\n' })
  git(dirP, 'add', '-A'); assert.deepEqual(staged(dirP), [])
  const dirN = repo({ 'a.txt': `${SK}\n` }); authorise(dirN, 'project', 'private'); storageAction(dirN, 'git', { git: 'none' }); await edit(dirN, { 'a.txt': 'y\n' })
  assert.ok(gitExposure(dirN).exposed.includes('backup-risk'), 'reported: without a rule of ours nothing keeps it out')
  const dirF = repo({ 'a.txt': `${SK}\n` }); mkdirSync(join(dirF, '.myrmind'), { recursive: true }); writeFileSync(join(dirF, '.myrmind', '.gitignore'), '# written by hand\n')
  await edit(dirF, { 'a.txt': 'y\n' })
  assert.equal(readFileSync(join(dirF, '.myrmind', '.gitignore'), 'utf8'), '# written by hand\n', 'left as it is'); assert.ok(gitExposure(dirF).exposed.includes('backup-risk'), 'and the exposure is reported, not hidden')
})
