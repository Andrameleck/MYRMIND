// Migrations of the database, with a consistent copy taken first and nothing committed unless the result checks out.
// The data of a project outlives every version of MYRMIND: a failed migration leaves the previous database as it was.
import { DatabaseSync } from 'node:sqlite'
import { copyFileSync, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs'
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

/** Puts a copy back in place of the database. The database it replaces is kept beside it. */
export function putBack(from, file, keep) {
  const db = new DatabaseSync(from)
  try {
    need(db.prepare('PRAGMA integrity_check').get()?.integrity_check === 'ok', 'restore: the copy is damaged')
    need(version(db) <= SCHEMA_VERSION, `restore: the copy has a newer schema (${version(db)}); update MYRMIND first`)
  } finally { db.close() }
  if (existsSync(file) && keep) snapshot(file, keep)
  // Copied beside, then renamed over: an interruption leaves the previous database or the restored one, never half of one.
  const part = `${file}.restoring`
  copyFileSync(from, part)
  for (const suffix of ['-wal', '-shm']) rmSync(file + suffix, { force: true })
  renameSync(part, file)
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
