// Migrations of the database, with a consistent copy taken first and nothing committed unless the result checks out.
// The data of a project outlives every version of MYRMIND: a failed migration leaves the previous database as it was.
import { DatabaseSync } from 'node:sqlite'
import { copyFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { SCHEMA_VERSION, TABLES } from './db.mjs'
import { backfill } from './observations.mjs'

/** From a version, the step that brings the schema to the next. Each step only adds: nothing is dropped or reset. */
export const MIGRATIONS = {
  5: db => db.exec('ALTER TABLE evidence ADD COLUMN judged TEXT'),
  // Observations of competence keep their provenance and whether they count in an estimate. Rows are kept, never dropped: the rule of core/observations.mjs fills the new columns.
  6: db => {
    const have = new Set(db.prepare('PRAGMA table_info(observations)').all().map(c => String(c.name)))
    for (const column of ["proof TEXT NOT NULL DEFAULT 'unknown'", 'origin TEXT', 'certainty TEXT', 'activation TEXT', 'counted INTEGER NOT NULL DEFAULT 1', 'excluded TEXT', 'rule INTEGER NOT NULL DEFAULT 1']) {
      if (!have.has(column.split(' ')[0])) db.exec(`ALTER TABLE observations ADD COLUMN ${column}`)
    }
    backfill(db)
  },
}

const version = db => Number(db.prepare('PRAGMA user_version').get()?.user_version)
const counts = (db, tables) => Object.fromEntries(tables.filter(t => db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t))
  .map(t => [t, Number(db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get()?.n)]))
const stamp = () => new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 17)

/** A consistent copy of a database, whatever its journal mode, at the given path. */
export function snapshot(file, to) {
  mkdirSync(dirname(to), { recursive: true })
  if (existsSync(to)) throw new Error(`backup: already exists: ${to}`)
  const db = new DatabaseSync(file)
  try { db.exec(`VACUUM INTO '${to.replace(/'/g, "''")}'`) } finally { db.close() }
  return to
}

/**
 * Puts a copy back as the content of the database, in ONE SQLite transaction on the database itself: no file is swapped, so the write-ahead log, the other
 * connections and an interruption stay SQLite's business. Either the previous content or the restored one. What is replaced is first kept in `keep`. An older copy
 * is migrated aside first.
 * A database that can not be opened, or a log left without its database, is NEVER replaced or removed here: another process may hold these files and nothing can
 * show that none does. The restored database is written beside (`<file>.restored`) and the operation stops, for the person to swap the files with everything closed.
 * @param {string} from @param {string} file @param {string | null} keep
 * @param {{wait?: number, step?: (name: 'replaced' | 'beside') => void}} [options] `wait`: how long to wait for another writer; `step`: for the tests, to interrupt
 */
export function putBack(from, file, keep, { wait = 10000, step = () => {} } = {}) {
  const work = mkdtempSync(join(dirname(file), '.restore-'))
  try {
    const source = join(work, 'source.sqlite')
    const check = new DatabaseSync(from)
    try {
      need(check.prepare('PRAGMA integrity_check').get()?.integrity_check === 'ok', 'restore: the copy is damaged')
      need(version(check) <= SCHEMA_VERSION, `restore: the copy has a newer schema (${version(check)}); update MYRMIND first`)
    } finally { check.close() }
    copyFileSync(from, source)
    migrate(source, { backups: work })
    const logs = ['-wal', '-journal'].some(suffix => existsSync(file + suffix) && statSync(file + suffix).size > 0)
    if (!existsSync(file) && !logs) { linkSync(source, file); return }   // a link fails if a database has appeared meanwhile
    if (!existsSync(file) || !healthy(file, wait)) {
      step('beside')
      const restored = `${file}.restored`
      need(!existsSync(restored), `restore: ${restored} already exists; take it or move it away first`)
      linkSync(source, restored)
      throw new Error(`restore: the database can not be opened; it was left untouched. The restored one is ${restored}. Close every MYRMIND window and process, move ${file}, ${file}-wal and ${file}-shm together into another folder, then rename the restored file to ${file}`)
    }
    migrate(file, { backups: join(dirname(file), 'backups') })
    if (keep) snapshot(file, keep)
    const db = new DatabaseSync(file, { enableForeignKeyConstraints: false })
    try {
      db.exec(`PRAGMA busy_timeout = ${Number(wait)}`)
      need(version(db) <= SCHEMA_VERSION, 'restore: the database has a newer schema; update MYRMIND first')
      db.exec(`ATTACH DATABASE '${source.replace(/'/g, "''")}' AS copy`)
      db.exec('BEGIN IMMEDIATE')
      try {
        const has = (schema, t) => !!db.prepare(`SELECT 1 FROM ${schema}.sqlite_master WHERE type = 'table' AND name = ?`).get(t)
        need(!has('main', 'leases') || !db.prepare('SELECT 1 FROM main.leases WHERE expires > ?').get(Date.now()), 'restore: a mission is running on this database; stop it first')
        for (const t of TABLES) {
          if (!has('main', t)) continue
          db.exec(`DELETE FROM main.${t}`)
          if (!has('copy', t)) continue
          const columns = db.prepare(`PRAGMA copy.table_info(${t})`).all().map(c => `"${c.name}"`).join(', ')
          db.exec(`INSERT INTO main.${t} (${columns}) SELECT ${columns} FROM copy.${t}`)
        }
        step('replaced')
        db.exec('COMMIT')
      } catch (error) { db.exec('ROLLBACK'); throw error }
    } finally { db.close() }
  } finally { rmSync(work, { recursive: true, force: true }) }
}

/** Whether the database can be opened and checks out, without writing to it. A database merely busy is not a damaged one: that error goes up. */
function healthy(file, wait) {
  let db = null
  try {
    db = new DatabaseSync(file, { readOnly: true })
    db.exec(`PRAGMA busy_timeout = ${Number(wait)}`)
    return db.prepare('PRAGMA quick_check').get()?.quick_check === 'ok'
  } catch (error) {
    if (/not a database|malformed/i.test(String(/** @type {any} */ (error).message))) return false
    throw error
  } finally { db?.close() }
}

function need(ok, why) { if (!ok) throw new Error(why) }

/**
 * Brings a database to the schema this core reads. Returns what was done; throws, with the database untouched, if it can not.
 * @param {string} file @param {{backups: string, migrations?: Record<number, (db: any) => void>, target?: number}} options
 */
export function migrate(file, { backups, migrations = MIGRATIONS, target = SCHEMA_VERSION }) {
  if (!existsSync(file)) return { from: null, to: target, migrated: false, backup: null }
  const db = new DatabaseSync(file)
  db.exec('PRAGMA busy_timeout = 10000')
  const from = version(db)
  try {
    if (from === 0 || from === target) { db.close(); return { from, to: from, migrated: false, backup: null } }
    if (from > target) throw new Error(`this database has schema ${from}, made by a newer MYRMIND; this one reads schema ${target}. Update MYRMIND: nothing was changed.`)
    for (let v = from; v < target; v++) need(migrations[v], `no migration from schema ${v}`)
  } catch (error) { db.close(); throw error }
  db.close()
  // 1. A consistent copy, kept whatever happens.
  const backup = snapshot(file, join(backups, `before-schema-${target}-${stamp()}.sqlite`))
  const work = new DatabaseSync(file)
  work.exec('PRAGMA busy_timeout = 10000')
  try {
    const before = counts(work, TABLES)
    // 2. All the steps, or none: one transaction, checked before it is committed.
    work.exec('BEGIN IMMEDIATE')
    try {
      for (let v = from; v < target; v++) { /** @type {any} */ (migrations)[v](work); work.exec(`PRAGMA user_version = ${v + 1}`) }
      const after = counts(work, TABLES)
      for (const [t, n] of Object.entries(before)) need(after[t] === n, `migration: table ${t} changed from ${n} to ${after[t]} rows`)
      need(work.prepare('PRAGMA integrity_check').get()?.integrity_check === 'ok', 'migration: the result is damaged')
      work.exec('COMMIT')
    } catch (error) { work.exec('ROLLBACK'); throw error }
    return { from, to: target, migrated: true, backup }
  } catch (error) {
    throw Object.assign(new Error(`migration to schema ${target} failed and was undone: ${/** @type {any} */ (error).message}. The previous database is intact; a copy is ${backup}.`), { backup })
  } finally { work.close() }
}
