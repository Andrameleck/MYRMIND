// Moving the data of a project (issue #45): the whole folder, verified, the database last; the original is never written to and never removed. Fake data only.
// What these tests do NOT show: a writer that does not take the activity lock (an editor, an older MYRMIND), a power cut, a full disk, Windows or macOS beyond CI, a writer that changes a file after the last verification.
// Run: node --test scripts/ci/test-move.mjs
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { authorise } from './core/home.mjs'
import { locate } from '../../app/storage.mjs'
import { storageAction } from '../../app/service.mjs'
import { manifest, moveStore, removeStore, takeOver, verifyCopy } from '../../app/store.mjs'
import { alone, hold } from '../../app/activity.mjs'
import { runMission } from './core/mission.mjs'
import { openDb } from '../../core/db.mjs'

const FILES = ['conversations.json', 'sessions.json', 'config.json', 'wiki/index.md', 'current/state.md', 'knowledge/k.md', 'scratch/attachments/spec.txt', 'scratch/note.md', 'forum/t.log',
  'runs/m1/answer.txt', 'backup/m1/a.js', 'backups/old.sqlite', 'conversations.json.damaged-1', 'something-added-later/x.bin']
function source() {
  const dir = mkdtempSync(join(tmpdir(), 'myrmind-move-'))
  const from = join(dir, 'from'), to = join(dir, 'to')
  for (const f of FILES) { mkdirSync(dirname(join(from, f)), { recursive: true }); writeFileSync(join(from, f), f === 'config.json' ? '{}' : `content of ${f}`) }
  const db = openDb(join(from, 'core.sqlite'))
  db.prepare("INSERT INTO links (source, type, target) VALUES ('a', 'about', 'b')").run()
  db.close()
  return { dir, from, to, before: manifest(from) }
}

test('the whole folder is carried, unknown files and links included, and verified; the original is as it was', () => {
  const s = source()
  symlinkSync('note.md', join(s.from, 'scratch', 'link'))
  const before = manifest(s.from)
  assert.equal(moveStore(s.from, s.to).verified, true)
  for (const f of FILES) assert.equal(readFileSync(join(s.to, f), 'utf8'), readFileSync(join(s.from, f), 'utf8'), f)
  assert.equal(readlinkSync(join(s.to, 'scratch', 'link')), 'note.md')
  assert.deepEqual(manifest(s.from), before)
  verifyCopy(s.from, s.to)
  assert.equal(moveStore(s.from, s.to).verified, true, 'run again on a complete copy: accepted')
})

test('a copy that is altered or incomplete is refused, what was created is taken back, the original stays', () => {
  for (const [why, spoil] of [['a file changed', to => writeFileSync(join(to, 'conversations.json'), 'other')], ['a file missing', to => rmSync(join(to, 'wiki/index.md'))]]) {
    const s = source()
    assert.throws(() => moveStore(s.from, s.to, { step: name => name === 'database' && spoil(s.to) }), /does not match/, why)
    assert.ok(!existsSync(join(s.to, 'core.sqlite')), why)
    assert.ok(!existsSync(join(s.to, 'runs/m1/answer.txt')), why)
    assert.deepEqual(manifest(s.from), s.before, why)
  }
})

test('the original changing during the copy refuses the move', () => {
  const s = source()
  assert.throws(() => moveStore(s.from, s.to, { step: name => name === 'database' && writeFileSync(join(s.from, 'sessions.json'), 'changed meanwhile') }), /does not match/)
  assert.ok(!existsSync(join(s.to, 'core.sqlite')))
})

test('a process killed in the middle leaves no database at the destination and can be run again', () => {
  const s = source()
  const module = new URL('../../app/store.mjs', import.meta.url).href
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', `const { moveStore } = await import(${JSON.stringify(module)}); let n = 0; moveStore(process.argv[1], process.argv[2], { step: () => { if (++n === 5) process.kill(process.pid, 'SIGKILL') } })`, s.from, s.to])
  assert.notEqual(r.status, 0)
  assert.ok(!existsSync(join(s.to, 'core.sqlite')))
  assert.deepEqual(manifest(s.from), s.before)
  assert.equal(moveStore(s.from, s.to).verified, true)
  verifyCopy(s.from, s.to)
})

test('a move demands a faithful copy: other content, or a file the original does not have, stops it before anything is written', () => {
  for (const [path, named] of [['wiki/index.md', /other content.*wiki\/index\.md/], ['wiki/extra.md', /other content.*wiki\/extra\.md/]]) {
    const s = source()
    mkdirSync(join(s.to, 'wiki'), { recursive: true })
    writeFileSync(join(s.to, path), 'newer')
    assert.throws(() => moveStore(s.from, s.to), named)
    assert.ok(!existsSync(join(s.to, 'conversations.json')))
    assert.equal(readFileSync(join(s.to, path), 'utf8'), 'newer')
  }
})

test('taking over keeps what the destination holds, says exactly what differs, claims no identity, and leaves the original', () => {
  const s = source()
  mkdirSync(join(s.to, 'wiki'), { recursive: true })
  writeFileSync(join(s.to, 'wiki/index.md'), 'newer')
  writeFileSync(join(s.to, 'forum'), 'a file where the original has a folder')
  const out = takeOver(s.from, s.to)
  assert.equal(out.identical, false)
  assert.equal(out.verified, undefined, 'no claim of a verified identical copy')
  assert.deepEqual(out.differences.sort((a, b) => a.path.localeCompare(b.path)),
    [{ path: 'forum', there: 'other content, kept' }, { path: 'forum/t.log', there: 'not carried' }, { path: 'wiki/index.md', there: 'other content, kept' }])
  assert.equal(readFileSync(join(s.to, 'wiki/index.md'), 'utf8'), 'newer')
  assert.ok(existsSync(join(s.to, 'conversations.json')))
  assert.deepEqual(manifest(s.from), s.before)
  const clean = source()
  assert.equal(takeOver(clean.from, clean.to).identical, true)
})

test('a mission or an operation holding the data refuses the move; during a move none can start; a dead holder holds nothing', () => {
  const s = source()
  const release = hold(s.from)
  const second = hold(s.from)
  assert.throws(() => alone(s.from, () => moveStore(s.from, s.to), { wait: 100 }), /working on this data/)
  second()
  assert.throws(() => alone(s.from, () => 1, { wait: 100 }), /working on this data/, 'one holder left is enough')
  release()
  alone(s.from, () => { assert.throws(() => hold(s.from, { wait: 100 }), /being moved/); moveStore(s.from, s.to) })
  const module = new URL('../../app/activity.mjs', import.meta.url).href
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', `const { hold } = await import(${JSON.stringify(module)}); hold(process.argv[1]); process.kill(process.pid, 'SIGKILL')`, s.from])
  assert.notEqual(r.status, 0)
  assert.equal(alone(s.from, () => 'free', { wait: 100 }), 'free')
})

test('the service refuses to move data that another process is working on', async () => {
  const ws = mkdtempSync(join(tmpdir(), 'myrmind-move-busy-'))
  authorise(ws, 'external')
  const from = locate(ws).dir
  openDb(join(from, 'core.sqlite')).close()
  const module = new URL('../../app/activity.mjs', import.meta.url).href
  const child = spawn(process.execPath, ['--input-type=module', '-e', `const { hold } = await import(${JSON.stringify(module)}); hold(process.argv[1]); console.log('held'); setInterval(() => {}, 1000)`, from])
  try {
    await new Promise((resolve, reject) => { child.stdout.on('data', resolve); child.on('exit', () => reject(new Error('the holder died'))) })
    assert.throws(() => storageAction(ws, 'move', { to: 'project' }), /working on this data/)
    assert.equal(locate(ws).mode, 'external')
    assert.ok(!existsSync(join(ws, '.myrmind', 'core.sqlite')))
  } finally { child.kill('SIGKILL') }
})

test('an unexpired lease refuses the move', () => {
  const s = source()
  const db = new DatabaseSync(join(s.from, 'core.sqlite'))
  db.prepare("INSERT INTO leases (mission, task, agent, token, expires) VALUES ('m', 't', 'a', 1, ?)").run(Date.now() + 60000)
  db.close()
  assert.throws(() => moveStore(s.from, s.to), /mission is running/)
})

test('removal is refused: for a copy that differs, and, while disabled, for a good one too', () => {
  const s = source()
  moveStore(s.from, s.to)
  assert.throws(() => removeStore(s.from, s.to), /disabled/)
  writeFileSync(join(s.to, 'forum/t.log'), 'x')
  assert.throws(() => removeStore(s.from, s.to), /does not match.*forum\/t\.log/)
  assert.deepEqual(manifest(s.from), s.before)
})

test('the engine service keeps the original even when removal is asked', () => {
  const ws = mkdtempSync(join(tmpdir(), 'myrmind-move-ws-'))
  authorise(ws, 'external')
  const from = locate(ws).dir
  openDb(join(from, 'core.sqlite')).close()
  writeFileSync(join(from, 'conversations.json'), '{"version":1,"items":[]}')
  const out = storageAction(ws, 'move', { to: 'project', removeOld: true })
  assert.equal(out.removed, false)
  assert.match(out.note, /disabled/)
  assert.ok(existsSync(join(from, 'core.sqlite')) && existsSync(join(from, 'conversations.json')))
  assert.ok(existsSync(join(ws, '.myrmind', 'conversations.json')))
})

test('while a real mission runs (stand-in model), the data can not be moved; once it is over, it can', async () => {
  const ws = mkdtempSync(join(tmpdir(), 'myrmind-move-mission-'))
  writeFileSync(join(ws, 'README'), 'x\n')
  authorise(ws, 'external')
  const refusals = []
  const answer = ({ schema }) => {
    try { storageAction(ws, 'move', { to: 'project' }); refusals.push('moved') } catch (e) { refusals.push(e.message) }
    return schema.properties.verdict ? { read: [], verdict: 'pass', reasons: 'ok' } : schema.properties.files ? { read: [], files: [], summary: 's', lesson: '', blocked: '', tasks: [] } : { read: [], text: 'fine' }
  }
  await runMission({ workspace: ws, mode: 'agent', objective: 'say fine', approval: 'never', accesses: [{ id: 'stand-in', backend: 'fake', model: 'none', answer }] })
  assert.ok(refusals.length)
  for (const r of refusals) assert.match(r, /working on this data/, "the lock refuses, whatever the leases")
  assert.equal(locate(ws).mode, 'external')
  assert.equal(storageAction(ws, 'move', { to: 'project' }).identical, true)
})

test('taking over an earlier version through the service declares every path that differs', () => {
  const ws = mkdtempSync(join(tmpdir(), 'myrmind-move-adopt-'))
  const old = join(ws, '.myrmind')
  mkdirSync(join(old, 'wiki'), { recursive: true })
  writeFileSync(join(old, 'wiki/index.md'), 'from the earlier version')
  openDb(join(old, 'core.sqlite')).close()
  authorise(ws, 'external')
  mkdirSync(join(locate(ws).dir, 'wiki'), { recursive: true })
  writeFileSync(join(locate(ws).dir, 'wiki/index.md'), 'already in the memory')
  const out = storageAction(ws, 'adoptLegacy')
  assert.equal(out.identical, false)
  assert.deepEqual(out.differences, [{ path: 'wiki/index.md', there: 'other content, kept' }])
  assert.equal(readFileSync(join(locate(ws).dir, 'wiki/index.md'), 'utf8'), 'already in the memory')
  assert.equal(readFileSync(join(old, 'wiki/index.md'), 'utf8'), 'from the earlier version')
})

test('the command door of the engine takes the data: a request waits for no move and is refused during one', () => {
  const ws = mkdtempSync(join(tmpdir(), 'myrmind-move-cli-'))
  authorise(ws, 'external')
  const cli = fileURLToPath(new URL('../../app/cli.mjs', import.meta.url))
  const ask = () => spawnSync(process.execPath, [cli], { input: `${JSON.stringify({ op: 'conversations.list', workspace: ws })}\n`, encoding: 'utf8', env: process.env }).stdout
  alone(locate(ws).dir, () => assert.match(ask(), /being moved/))
  assert.match(ask(), /"type":"result"/)
})
