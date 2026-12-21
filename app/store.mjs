// The maintenance of a data folder: configuration, backup and restore, move, verification. All of it works on the folder alone.
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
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

/**
 * Copies a data folder to another place and verifies the copy. The original is not touched: removing it is a separate step,
 * taken only when the copy has been verified.
 */
export function moveStore(from, to) {
  need(existsSync(dbFile(from)), 'move: nothing to move')
  need(!existsSync(dbFile(to)), 'move: the destination already holds a database')
  mkdirSync(to, { recursive: true, mode: 0o700 })
  snapshot(dbFile(from), dbFile(to))
  for (const name of ['store.json', 'config.json', 'sessions.json']) if (existsSync(join(from, name))) copyFileSync(join(from, name), join(to, name))
  for (const name of ['knowledge', 'backups', 'runs']) if (existsSync(join(from, name))) cpSync(join(from, name), join(to, name), { recursive: true })
  const a = verifyStore(from)
  const b = verifyStore(to)
  const same = a.ok && b.ok && JSON.stringify(a.counts) === JSON.stringify(b.counts) && a.schema === b.schema
  if (!same) { rmSync(dbFile(to), { force: true }); throw new Error('move: the copy does not match the original; the original is intact and the copy was removed') }
  return { verified: true, counts: b.counts }
}

/** Removes a data folder, only once a verified copy elsewhere is given. */
export function removeStore(dir, copy) {
  const a = verifyStore(dir)
  const b = verifyStore(copy)
  need(a.ok && b.ok && JSON.stringify(a.counts) === JSON.stringify(b.counts), 'remove: the copy does not match; nothing was removed')
  rmSync(dir, { recursive: true, force: true })
}

function need(ok, why) { if (!ok) throw new Error(why) }
