// Moving the data of a project (issue #45): the whole folder, verified, the database last; the original is never written to and never removed. Fake data only.
// What these tests do NOT show: a power cut, a full disk, Windows or macOS beyond CI, a writer that changes a file after the last verification.
// Run: node --test scripts/ci/test-move.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { authorise } from './core/home.mjs'
import { locate } from '../../app/storage.mjs'
import { storageAction } from '../../app/service.mjs'
import { manifest, moveStore, removeStore, verifyCopy } from '../../app/store.mjs'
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

test('other content already at the destination refuses the move before anything is written; taking over an earlier version keeps it', () => {
  const s = source()
  mkdirSync(join(s.to, 'wiki'), { recursive: true })
  writeFileSync(join(s.to, 'wiki/index.md'), 'newer')
  assert.throws(() => moveStore(s.from, s.to), /other content.*wiki\/index\.md/)
  assert.ok(!existsSync(join(s.to, 'conversations.json')))
  moveStore(s.from, s.to, { keepExisting: true })
  assert.equal(readFileSync(join(s.to, 'wiki/index.md'), 'utf8'), 'newer')
  assert.ok(existsSync(join(s.to, 'conversations.json')))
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
