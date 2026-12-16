// SQLite storage. Projection tables are only ever written by core/state.mjs, from events.
const [major, minor] = process.versions.node.split('.').map(Number)
if (major < 22 || (major === 22 && minor < 13)) throw new Error(`The MYRMIND core needs Node.js 22.13 or later (node:sqlite); this is ${process.versions.node}`)
const { DatabaseSync } = await import('node:sqlite')

export const SCHEMA_VERSION = 1

const SCHEMA = `
CREATE TABLE IF NOT EXISTS events (
  seq INTEGER PRIMARY KEY, id TEXT NOT NULL, at INTEGER NOT NULL, run TEXT NOT NULL, type TEXT NOT NULL,
  mission TEXT NOT NULL, mode TEXT NOT NULL, schema_version INTEGER NOT NULL, idempotency_key TEXT NOT NULL UNIQUE,
  command_key TEXT NOT NULL, command_hash TEXT NOT NULL, author TEXT NOT NULL, caused_by TEXT, correlation TEXT,
  version INTEGER NOT NULL, payload TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS events_command ON events(command_key);
CREATE TABLE IF NOT EXISTS goals (
  mission TEXT PRIMARY KEY, mode TEXT NOT NULL, objective TEXT NOT NULL, criteria TEXT NOT NULL, budget TEXT NOT NULL,
  params TEXT NOT NULL, seed INTEGER NOT NULL, status TEXT);
CREATE TABLE IF NOT EXISTS agents (
  mission TEXT NOT NULL, id TEXT NOT NULL, role TEXT NOT NULL, parent TEXT, state TEXT NOT NULL, PRIMARY KEY (mission, id));
CREATE TABLE IF NOT EXISTS tasks (
  mission TEXT NOT NULL, id TEXT NOT NULL, state TEXT NOT NULL, revision INTEGER NOT NULL, attempts INTEGER NOT NULL,
  max_attempts INTEGER NOT NULL, deps TEXT NOT NULL, write_set TEXT NOT NULL, read_set TEXT NOT NULL, criteria TEXT NOT NULL,
  critical INTEGER NOT NULL, peer_review INTEGER NOT NULL, difficulty REAL NOT NULL, domain TEXT NOT NULL,
  producer TEXT, model TEXT, result TEXT, proof TEXT, PRIMARY KEY (mission, id));
CREATE TABLE IF NOT EXISTS leases (
  mission TEXT NOT NULL, task TEXT NOT NULL, agent TEXT NOT NULL, token INTEGER NOT NULL, expires INTEGER NOT NULL,
  PRIMARY KEY (mission, task));
CREATE TABLE IF NOT EXISTS activations (
  mission TEXT NOT NULL, id TEXT NOT NULL, agent TEXT NOT NULL, task TEXT, revision INTEGER, action TEXT NOT NULL,
  model TEXT NOT NULL, state TEXT NOT NULL, estimate REAL NOT NULL, charged REAL, measured INTEGER, usage TEXT,
  started INTEGER NOT NULL, ended INTEGER, PRIMARY KEY (mission, id));
CREATE TABLE IF NOT EXISTS observations (
  seq INTEGER PRIMARY KEY, mission TEXT NOT NULL, agent TEXT NOT NULL, model TEXT NOT NULL, domain TEXT NOT NULL,
  difficulty REAL NOT NULL, ok INTEGER NOT NULL, quality REAL, method TEXT NOT NULL, task TEXT NOT NULL, revision INTEGER NOT NULL);
`

export const TABLES = ['events', 'goals', 'agents', 'tasks', 'leases', 'activations', 'observations']

const sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
const busy = error => /busy|locked/i.test(String(error?.message))

// Switching a fresh file to WAL can answer "busy" at once, whatever busy_timeout says.
function retry(action) {
  for (let i = 0; ; i++) {
    try { return action() } catch (error) {
      if (!busy(error) || i >= 200) throw error
      sleep(10 + (i % 7))
    }
  }
}

export function openDb(path = ':memory:') {
  const db = new DatabaseSync(path)
  db.exec('PRAGMA busy_timeout = 10000')
  retry(() => db.exec('PRAGMA journal_mode = WAL'))
  db.exec('PRAGMA synchronous = FULL')
  retry(() => db.exec(SCHEMA))
  return db
}

/** One write transaction: the lock is taken before anything is read, so checks can not go stale. */
export function transaction(db, action) {
  retry(() => db.exec('BEGIN IMMEDIATE'))
  try {
    const result = action()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

/** Every row of every table, in a stable order: two equal states dump the same. */
export function dump(db) {
  return Object.fromEntries(TABLES.map(t => [t, db.prepare(`SELECT * FROM ${t}`).all().map(r => JSON.stringify(r)).sort()]))
}
