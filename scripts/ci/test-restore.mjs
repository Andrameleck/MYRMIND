// The restoration of a database (issue #39): one transaction on the database, so that the write-ahead log, the other connections and an interruption can not leave a mix.
// Run: node --test scripts/ci/test-restore.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { openDb } from '../../core/db.mjs'
import { putBack, snapshot } from '../../core/migrate.mjs'

const link = (db, name) => db.prepare("INSERT INTO links (source, type, target) VALUES (?, 'about', 'x')").run(name)
const links = file => { const db = new DatabaseSync(file); try { return db.prepare('SELECT source FROM links ORDER BY source').all().map(r => r.source) } finally { db.close() } }
/** A database with a copy holding `old`, then `later` committed and still in the log, a connection being left open. */
function scene() {
  const dir = mkdtempSync(join(tmpdir(), 'myrmind-restore-'))
  const file = join(dir, 'core.sqlite'), copy = join(dir, 'copy.sqlite'), keep = join(dir, 'kept.sqlite')
  const db = openDb(file)
  link(db, 'old')
  snapshot(file, copy)
  link(db, 'later')
  assert.ok(statSync(`${file}-wal`).size > 0, 'the last write is in the log')
  return { dir, file, copy, keep, db }
}

test('with another connection open and writes in the log: restored, what was replaced is kept, the other connection sees it', () => {
  const s = scene()
  putBack(s.copy, s.file, s.keep)
  assert.deepEqual(s.db.prepare('SELECT source FROM links').all().map(r => r.source), ['old'])
  assert.deepEqual(links(s.keep), ['later', 'old'])
  link(s.db, 'after')
  assert.deepEqual(links(s.file), ['after', 'old'])
  s.db.close()
  assert.deepEqual(readdirSync(s.dir).filter(n => n.startsWith('.restore-')), [])
})

test('an error during the restoration rolls everything back', () => {
  const s = scene()
  assert.throws(() => putBack(s.copy, s.file, s.keep, { step: () => { throw new Error('interrupted') } }), /interrupted/)
  assert.deepEqual(links(s.file), ['later', 'old'])
  s.db.close()
})

test('a process killed in the middle of the restoration leaves the previous content, log included', () => {
  const s = scene()
  s.db.close()
  const module = new URL('../../core/migrate.mjs', import.meta.url).href
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', `const { putBack } = await import(${JSON.stringify(module)}); putBack(process.argv[1], process.argv[2], process.argv[3], { step: () => process.kill(process.pid, 'SIGKILL') })`, s.copy, s.file, s.keep])
  assert.notEqual(r.status, 0)
  assert.deepEqual(links(s.file), ['later', 'old'])
})

test('another writer holds the database: refused, nothing changed', () => {
  const s = scene()
  s.db.exec('BEGIN IMMEDIATE')
  assert.throws(() => putBack(s.copy, s.file, s.keep, { wait: 100 }), /locked|busy/)
  s.db.exec('ROLLBACK')
  assert.deepEqual(links(s.file), ['later', 'old'])
  s.db.close()
})

test('a running mission refuses the restoration; an expired lease does not', () => {
  const s = scene()
  const lease = expires => s.db.prepare("INSERT OR REPLACE INTO leases (mission, task, agent, token, expires) VALUES ('m', 't', 'a', 1, ?)").run(expires)
  lease(Date.now() + 60000)
  assert.throws(() => putBack(s.copy, s.file, join(s.dir, 'k1.sqlite')), /mission is running/)
  assert.deepEqual(links(s.file), ['later', 'old'])
  lease(1)
  putBack(s.copy, s.file, join(s.dir, 'k2.sqlite'))
  assert.deepEqual(links(s.file), ['old'])
  s.db.close()
})

test('a database that can not be opened is copied aside before it is replaced', () => {
  const s = scene()
  s.db.close()
  writeFileSync(s.file, 'this is not a database'.repeat(100))
  putBack(s.copy, s.file, s.keep)
  assert.deepEqual(links(s.file), ['old'])
  assert.match(readFileSync(`${s.keep}.damaged`, 'utf8'), /not a database/)
})
