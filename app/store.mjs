// The maintenance of a data folder: configuration, backup and restore, move, verification. All of it works on the folder alone.
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, renameSync, rmdirSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { SCHEMA_VERSION, TABLES } from '../core/db.mjs'
import { snapshot, putBack } from '../core/migrate.mjs'

export const DB = 'core.sqlite'
const stamp = () => new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 17)
// A field that names a credential. 'tokens' (a budget) is not one; 'authToken' is.
const CREDENTIAL = /key|secret|password|credential|authorization|token$|^auth(?!or)/i
const SECRET_VALUE = /sk-[A-Za-z0-9_-]{16,}|-----BEGIN [A-Z ]*PRIVATE KEY|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}/

/** What may not be in a file that can be shared: a field that looks like a credential, a value that looks like one. */
export function secretsIn(value, path = '') {
  const found = []
  if (typeof value === 'string') { if (SECRET_VALUE.test(value)) found.push(path || '(text)') }
  else if (Array.isArray(value)) value.forEach((v, i) => found.push(...secretsIn(v, `${path}[${i}]`)))
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) {
    if (CREDENTIAL.test(k)) found.push(`${path}.${k}`.replace(/^\./, ''))
    else found.push(...secretsIn(v, `${path}.${k}`.replace(/^\./, '')))
  }
  return found
}

/** The configuration of the project: non-sensitive, shareable. Never a credential. */
export function readConfig(dir) {
  // Only an absent file means "no configuration": an unreadable one would silently drop the caps it sets (issue #39).
  try {
    const config = JSON.parse(readFileSync(join(dir, 'config.json'), 'utf8'))
    if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error('not a configuration')
    return config
  } catch (e) {
    if (/** @type {any} */ (e).code === 'ENOENT') return {}
    throw new Error(`config: ${join(dir, 'config.json')} can not be read (${/** @type {any} */ (e).message}); correct it, or replace it explicitly: nothing was changed`)
  }
}
/** A damaged configuration is replaced only on an explicit decision (`replaceDamaged`), and kept beside. Written whole or not at all. */
export function writeConfig(dir, config, { replaceDamaged = false } = {}) {
  const bad = secretsIn(config)
  if (bad.length) throw new Error(`config: a shared configuration holds no credential (${bad.join(', ')})`)
  mkdirSync(dir, { recursive: true })
  const target = join(dir, 'config.json')
  try { readConfig(dir) } catch (e) {
    if (replaceDamaged !== true) throw e
    copyFileSync(target, `${target}.damaged-${Date.now()}`)
  }
  writeFileSync(`${target}.${process.pid}.tmp`, `${JSON.stringify(config, null, 2)}\n`)
  renameSync(`${target}.${process.pid}.tmp`, target)
}

const dbFile = dir => join(dir, DB)

export function backupStore(dir, label = 'manual') {
  need(existsSync(dbFile(dir)), 'backup: there is no database yet')
  return snapshot(dbFile(dir), join(dir, 'backups', `${stamp()}-${label.replace(/[^a-z0-9-]/gi, '')}.sqlite`))
}

export function listBackups(dir) {
  const from = join(dir, 'backups')
  if (!existsSync(from)) return []
  return readdirSync(from).filter(f => f.endsWith('.sqlite')).sort().reverse().map(name => ({ name, bytes: statSync(join(from, name)).size }))
}

/** Puts a backup back; what it replaces is kept first. A backup of a newer schema is refused. */
export function restoreStore(dir, name) {
  const from = join(dir, 'backups', String(name).replace(/[^A-Za-z0-9._-]/g, ''))
  need(existsSync(from), `restore: no such backup: ${name}`)
  putBack(from, dbFile(dir), join(dir, 'backups', `${stamp()}-before-restore.sqlite`))
  return verifyStore(dir)
}

/** Integrity, schema and the size of every table: what a person (or a test) compares before trusting a copy. */
export function verifyStore(dir) {
  need(existsSync(dbFile(dir)), 'verify: there is no database')
  const db = new DatabaseSync(dbFile(dir), { readOnly: true })
  try {
    const schema = Number(db.prepare('PRAGMA user_version').get()?.user_version)
    const integrity = String(db.prepare('PRAGMA integrity_check').get()?.integrity_check)
    const counts = Object.fromEntries(TABLES.filter(t => db.prepare("SELECT 1 FROM sqlite_master WHERE name = ?").get(t)).map(t => [t, Number(db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get()?.n)]))
    return { ok: integrity === 'ok' && schema <= SCHEMA_VERSION, schema, integrity, counts }
  } finally { db.close() }
}

// What is not carried: the database and its logs (copied as one consistent snapshot), the Git rule MYRMIND writes (written again for the new place), a lock, a restoration in progress.
const DB_FILES = [DB, `${DB}-wal`, `${DB}-shm`, `${DB}-journal`]
const notCarried = (dir, rel) => DB_FILES.includes(rel) || ['conversations.json.lock', 'activity.lock'].includes(rel) || /^\.restore-|\.moving$/.test(rel)
  || (rel === '.gitignore' && readFileSync(join(dir, rel), 'utf8').startsWith('# MYRMIND: managed file'))

/** Every file, link and folder of a data folder with what it holds. Anything that can not be copied faithfully stops the operation. */
export function manifest(dir) {
  const out = new Map()
  const walk = rel => {
    for (const e of readdirSync(join(dir, rel), { withFileTypes: true })) {
      const path = rel ? `${rel}/${e.name}` : e.name
      if (notCarried(dir, path)) continue
      if (e.isDirectory()) { out.set(path, 'folder'); walk(path) }
      else if (e.isSymbolicLink()) out.set(path, `link:${readlinkSync(join(dir, path))}`)
      else if (e.isFile()) out.set(path, `file:${createHash('sha256').update(readFileSync(join(dir, path))).digest('hex')}`)
      else throw new Error(`move: ${join(dir, path)} is neither a file, a folder nor a link: it can not be copied`)
    }
  }
  walk('')
  return out
}

/** The content of every table, as one fingerprint each: two files of the same database are not the same bytes, their rows are. */
function rows(file) {
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    need(db.prepare('PRAGMA integrity_check').get()?.integrity_check === 'ok', `move: ${file} is damaged`)
    const out = [`schema:${db.prepare('PRAGMA user_version').get()?.user_version}`]
    for (const t of TABLES.filter(t => db.prepare("SELECT 1 FROM sqlite_master WHERE name = ?").get(t))) {
      const hash = createHash('sha256')
      for (const row of db.prepare(`SELECT * FROM ${t} ORDER BY rowid`).iterate()) hash.update(JSON.stringify(row))
      out.push(`${t}:${hash.digest('hex')}`)
    }
    return out.join('\n')
  } finally { db.close() }
}

/** Refuses unless `copy` holds everything `dir` holds, database rows included. */
export function verifyCopy(dir, copy) {
  const there = manifest(copy)
  const different = [...manifest(dir)].filter(([p, what]) => p === 'store.json' ? !there.has(p) : there.get(p) !== what).map(([p]) => p)
  need(!different.length, `copy: does not match, ${different.length} missing or different: ${different.slice(0, 5).join(', ')}`)
  need(existsSync(dbFile(copy)) && rows(dbFile(dir)) === rows(dbFile(copy)), 'copy: the database does not match')
}

/** What `from` holds that `to` does not hold identically, each with what became of it: nothing is ever written over. */
export function compareStores(from, to) {
  const there = manifest(to)
  const out = [...manifest(from)].filter(([path, what]) => there.get(path) !== what)
    .map(([path]) => ({ path, there: there.has(path) ? 'other content, kept' : 'not carried' }))
  if (existsSync(dbFile(from))) {
    if (!existsSync(dbFile(to))) out.push({ path: DB, there: 'not carried' })
    else if (rows(dbFile(from)) !== rows(dbFile(to))) out.push({ path: DB, there: 'other content, kept' })
  }
  return out
}

/** Copies what the destination lacks, verifies it, and puts the database in place LAST. A file already there is never written to. */
function carry(from, to, source, there, step, check) {
  const db = new DatabaseSync(dbFile(from), { readOnly: true })
  try { need(!db.prepare('SELECT 1 FROM leases WHERE expires > ?').get(Date.now()), 'move: a mission is running; stop it first') } finally { db.close() }
  const made = []
  const part = `${dbFile(to)}.moving`
  // A folder the destination holds as something else (a file, a link) is not entered: writing through it would leave the folder.
  const closed = [...source].filter(([p, what]) => what === 'folder' && there.has(p) && there.get(p) !== 'folder').map(([p]) => `${p}/`)
  try {
    for (const [path, what] of source) {
      if (there.has(path) || closed.some(c => path.startsWith(c))) continue
      const target = join(to, path)
      if (what === 'folder') mkdirSync(target, { recursive: true })
      else if (what.startsWith('link:')) symlinkSync(what.slice(5), target)
      else { copyFileSync(join(from, path), `${target}.moving`); renameSync(`${target}.moving`, target) }
      made.push(target)
      step(path)
    }
    rmSync(part, { force: true })
    snapshot(dbFile(from), part)
    step('database')
    const now = manifest(from)
    need(JSON.stringify([...now]) === JSON.stringify([...source]), 'move: the copy does not match the original, which changed during the copy')
    check(manifest(to))
    need(rows(dbFile(from)) === rows(part), 'move: the copy of the database does not match the original')
    renameSync(part, dbFile(to))
  } catch (error) {
    // Only what this run created is taken back; the original was never written to.
    for (const path of made.reverse()) try { lstatSync(path).isDirectory() ? rmdirSync(path) : unlinkSync(path) } catch {}
    rmSync(part, { force: true })
    throw error
  }
}

/** What differs from a faithful copy: missing, other content, or a file the original does not have. `store.json` names the place itself, so only its presence is asked. */
const unfaithful = (source, there) => [
  ...[...source].filter(([p, what]) => p === 'store.json' ? !there.has(p) : there.get(p) !== what).map(([p]) => p),
  ...[...there].filter(([p, what]) => what !== 'folder' && p !== 'store.json' && !source.has(p)).map(([p]) => p),
]

/**
 * MOVES a whole data folder to another place: a faithful copy, verified file by file, or nothing (issue #45). The original is never written to. The database is put
 * in place last: a destination that has one has a complete copy; an interrupted move has none and can be run again. Anything at the destination that the original
 * does not hold identically stops the move before anything is written. The caller holds the original alone (app/activity.mjs).
 * @param {string} from @param {string} to @param {{step?: (name: string) => void}} [options] `step`: for the tests, to interrupt or alter
 */
export function moveStore(from, to, { step = () => {} } = {}) {
  need(existsSync(dbFile(from)), 'move: nothing to move')
  const source = manifest(from)
  if (existsSync(dbFile(to))) {
    // Run again after an interruption that came once the copy was complete.
    try { verifyCopy(from, to); need(!unfaithful(source, manifest(to)).length, 'differs') } catch { throw new Error('move: the destination already holds a database') }
    return { verified: true, identical: true, counts: verifyStore(to).counts, files: source.size }
  }
  mkdirSync(to, { recursive: true, mode: 0o700 })
  const there = manifest(to)
  const clash = [...there].filter(([p, what]) => what !== 'folder' && p !== 'store.json' && source.get(p) !== what).map(([p]) => p)
  need(!clash.length, `move: the destination already holds other content, nothing was copied: ${clash.slice(0, 5).join(', ')}`)
  carry(from, to, source, there, step, copied => {
    const different = unfaithful(source, copied)
    need(!different.length, `move: the copy does not match the original, missing or different: ${different.slice(0, 5).join(', ')}`)
  })
  return { verified: true, identical: true, counts: verifyStore(to).counts, files: source.size }
}

/**
 * TAKES OVER the data an earlier version left, into a memory that has no database yet. NOT a faithful copy: what the destination already holds stays and wins. The
 * result says which paths differ and never claims identity unless none does. The original is never written to.
 * @param {string} from @param {string} to @param {{step?: (name: string) => void}} [options]
 */
export function takeOver(from, to, { step = () => {} } = {}) {
  need(existsSync(dbFile(from)), 'take over: there is no database to take over')
  need(!existsSync(dbFile(to)), 'take over: the destination already holds a database')
  mkdirSync(to, { recursive: true, mode: 0o700 })
  const source = manifest(from)
  const there = manifest(to)
  carry(from, to, source, there, step, copied => {
    const lost = [...source].filter(([p, what]) => !there.has(p) && copied.has(p) && copied.get(p) !== what).map(([p]) => p)
    need(!lost.length, `take over: the copy does not match the original: ${lost.slice(0, 5).join(', ')}`)
  })
  const differences = compareStores(from, to)
  return { identical: !differences.length, differences, counts: verifyStore(to).counts }
}

/** Removal of a data folder is DISABLED until it has been validated (issue #45): the copy is checked, and nothing is ever removed here. */
export function removeStore(dir, copy) {
  verifyCopy(dir, copy)
  throw new Error('remove: removing a data folder is disabled for now (issue #45); the original is kept')
}

function need(ok, why) { if (!ok) throw new Error(why) }
