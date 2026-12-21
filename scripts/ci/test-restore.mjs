// The restoration of a database (issue #39): one transaction on a database that opens; a database that does not is never replaced or removed.
// What these tests do NOT show: a power cut, a kill during COMMIT itself (SQLite's own guarantee), a restoration on Windows or macOS.
// Run: node --test scripts/ci/test-restore.mjs
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync, existsSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { openDb, SCHEMA_VERSION } from '../../core/db.mjs'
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

test('with another connection open (idle) and writes in the log: restored, what was replaced is kept, the other connection sees it', () => {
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

test('a process killed after the rows are replaced and before COMMIT leaves the previous content, log included', () => {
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

test('an unexpired lease refuses the restoration; an expired one does not (a mission holding no lease is not detected)', () => {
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

test('a reader in the middle of a transaction keeps seeing the previous content until it ends', () => {
  const s = scene()
  s.db.exec('BEGIN')
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM links').get().n, 2)
  putBack(s.copy, s.file, s.keep)
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM links').get().n, 2)
  s.db.exec('COMMIT')
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM links').get().n, 1)
  s.db.close()
})

test('a copy from schema 5 is migrated aside, then restored into the current database; the copy itself is not modified', () => {
  const s = scene()
  const old = new DatabaseSync(s.copy)
  old.exec("INSERT INTO observations (mission, agent, model, domain, difficulty, ok, method, task, revision) VALUES ('m', 'a', 'x', 'd', 1, 1, 'tests', 't', 1)")
  old.exec("INSERT INTO evidence (id, claim, revision, type, ref, author, strength) VALUES ('e', 'c', 1, 'file', 'r', 'a', 1)")
  old.exec('ALTER TABLE evidence DROP COLUMN judged')
  for (const column of ['proof', 'origin', 'certainty', 'activation', 'counted', 'excluded', 'rule']) old.exec(`ALTER TABLE observations DROP COLUMN ${column}`)
  old.exec('PRAGMA user_version = 5')
  old.close()
  const bytes = readFileSync(s.copy)
  putBack(s.copy, s.file, s.keep)
  assert.deepEqual(readFileSync(s.copy), bytes)
  assert.equal(s.db.prepare('PRAGMA user_version').get().user_version, SCHEMA_VERSION)
  assert.deepEqual(links(s.file), ['old'])
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM observations').get().n, 1)
  assert.equal(s.db.prepare('SELECT judged FROM evidence').get().judged, null)
  assert.ok(s.db.prepare('SELECT proof FROM observations').get().proof)
  s.db.close()
})

/** A database damaged under an open connection, with a log beside it. */
function damagedScene() {
  const s = scene()
  s.db.exec('PRAGMA wal_checkpoint(TRUNCATE)')   // otherwise the log alone still holds a readable database
  link(s.db, 'in the log only')
  writeFileSync(s.file, 'this is not a database'.repeat(100))
  const state = () => ['', '-wal'].map(x => readFileSync(s.file + x).toString('base64'))
  return { ...s, state, before: state() }
}

test('a database that can not be opened is left byte for byte, with its log, though a connection is open: the restored one is written beside', () => {
  const s = damagedScene()
  assert.throws(() => putBack(s.copy, s.file, s.keep), /left untouched/)
  assert.deepEqual(s.state(), s.before)
  assert.deepEqual(links(`${s.file}.restored`), ['old'])
  assert.throws(() => putBack(s.copy, s.file, s.keep), /already exists/)
})

test('killed before the restored file is written beside a damaged database: the originals are as they were', () => {
  const s = damagedScene()
  const module = new URL('../../core/migrate.mjs', import.meta.url).href
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', `const { putBack } = await import(${JSON.stringify(module)}); putBack(process.argv[1], process.argv[2], null, { step: () => process.kill(process.pid, 'SIGKILL') })`, s.copy, s.file])
  assert.notEqual(r.status, 0)
  assert.deepEqual(s.state(), s.before)
  assert.ok(!existsSync(`${s.file}.restored`))
})

test('a log left without its database is not paired with a restored one', () => {
  const s = scene()
  const wal = readFileSync(`${s.file}-wal`)
  s.db.close()
  unlinkSync(s.file)
  writeFileSync(`${s.file}-wal`, wal)
  assert.throws(() => putBack(s.copy, s.file, s.keep), /left untouched/)
  assert.ok(!existsSync(s.file))
  assert.deepEqual(readFileSync(`${s.file}-wal`), wal)
})
