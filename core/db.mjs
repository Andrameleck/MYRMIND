// SQLite storage. Projection tables are only ever written by core/state.mjs, from events.
const [major, minor] = process.versions.node.split('.').map(Number)
if (major < 22 || (major === 22 && minor < 13)) throw new Error(`The MYRMIND core needs Node.js 22.13 or later (node:sqlite); this is ${process.versions.node}`)
const { DatabaseSync } = await import('node:sqlite')

// The version of the database schema, independent of the version of MYRMIND. A newer schema is never written by an older
// core; an older one is migrated (core/migrate.mjs) before it is opened.
export const SCHEMA_VERSION = 7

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
  mission TEXT NOT NULL, id TEXT NOT NULL, role TEXT NOT NULL, parent TEXT, state TEXT NOT NULL, profile TEXT, PRIMARY KEY (mission, id));
CREATE TABLE IF NOT EXISTS tasks (
  mission TEXT NOT NULL, id TEXT NOT NULL, state TEXT NOT NULL, revision INTEGER NOT NULL, attempts INTEGER NOT NULL,
  max_attempts INTEGER NOT NULL, deps TEXT NOT NULL, write_set TEXT NOT NULL, read_set TEXT NOT NULL, criteria TEXT NOT NULL,
  critical INTEGER NOT NULL, peer_review INTEGER NOT NULL, difficulty REAL NOT NULL, domain TEXT NOT NULL,
  producer TEXT, model TEXT, result TEXT, proof TEXT, title TEXT NOT NULL, kind TEXT NOT NULL, requirements TEXT, overtaken TEXT, assignee TEXT,
  PRIMARY KEY (mission, id));
CREATE TABLE IF NOT EXISTS leases (
  mission TEXT NOT NULL, task TEXT NOT NULL, agent TEXT NOT NULL, token INTEGER NOT NULL, expires INTEGER NOT NULL,
  PRIMARY KEY (mission, task));
CREATE TABLE IF NOT EXISTS activations (
  mission TEXT NOT NULL, id TEXT NOT NULL, agent TEXT NOT NULL, task TEXT, revision INTEGER, action TEXT NOT NULL,
  model TEXT, kind TEXT NOT NULL, estimate_ms REAL NOT NULL, state TEXT NOT NULL, estimate REAL NOT NULL, charged REAL, measured INTEGER, usage TEXT,
  started INTEGER NOT NULL, ended INTEGER, verdict TEXT, changes TEXT, follow TEXT, PRIMARY KEY (mission, id));
CREATE TABLE IF NOT EXISTS observations (
  seq INTEGER PRIMARY KEY, mission TEXT NOT NULL, agent TEXT NOT NULL, model TEXT NOT NULL, domain TEXT NOT NULL,
  difficulty REAL NOT NULL, ok INTEGER NOT NULL, quality REAL, method TEXT NOT NULL, task TEXT NOT NULL, revision INTEGER NOT NULL,
  proof TEXT NOT NULL DEFAULT 'unknown', origin TEXT, certainty TEXT, activation TEXT, counted INTEGER NOT NULL DEFAULT 1, excluded TEXT, rule INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS signals (
  mission TEXT NOT NULL, node TEXT NOT NULL, channel TEXT NOT NULL, value REAL NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (mission, node, channel));
CREATE TABLE IF NOT EXISTS population (mission TEXT PRIMARY KEY, epoch TEXT NOT NULL, target INTEGER NOT NULL, above INTEGER NOT NULL, below INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (
  mission TEXT NOT NULL, id TEXT NOT NULL, agent TEXT NOT NULL, resource TEXT NOT NULL, turns INTEGER NOT NULL, context REAL NOT NULL,
  state TEXT NOT NULL, activation TEXT NOT NULL, seq INTEGER NOT NULL, PRIMARY KEY (mission, id));
CREATE TABLE IF NOT EXISTS decisions (
  mission TEXT NOT NULL, id TEXT NOT NULL, task TEXT, data TEXT NOT NULL, PRIMARY KEY (mission, id));
CREATE TABLE IF NOT EXISTS claims (
  id TEXT PRIMARY KEY, revision INTEGER NOT NULL, mission TEXT NOT NULL, batch TEXT, author TEXT NOT NULL, scope TEXT NOT NULL,
  kind TEXT NOT NULL, text TEXT NOT NULL, conditions TEXT NOT NULL, files TEXT NOT NULL, status TEXT NOT NULL, review TEXT,
  rejected INTEGER NOT NULL, stale TEXT, superseded_by TEXT, review_after INTEGER, seq INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS claim_history (
  claim TEXT NOT NULL, revision INTEGER NOT NULL, seq INTEGER NOT NULL, text TEXT NOT NULL, conditions TEXT NOT NULL, PRIMARY KEY (claim, revision));
CREATE TABLE IF NOT EXISTS evidence (
  id TEXT PRIMARY KEY, claim TEXT NOT NULL, revision INTEGER NOT NULL, type TEXT NOT NULL, ref TEXT NOT NULL,
  author TEXT NOT NULL, strength INTEGER NOT NULL, judged TEXT);
CREATE TABLE IF NOT EXISTS links (source TEXT NOT NULL, type TEXT NOT NULL, target TEXT NOT NULL, PRIMARY KEY (source, type, target));
CREATE TABLE IF NOT EXISTS batches (mission TEXT NOT NULL, id TEXT NOT NULL, state TEXT NOT NULL, opened INTEGER NOT NULL, PRIMARY KEY (mission, id));
CREATE TABLE IF NOT EXISTS batch_tasks (mission TEXT NOT NULL, batch TEXT NOT NULL, task TEXT NOT NULL, PRIMARY KEY (mission, batch, task));
CREATE TABLE IF NOT EXISTS batch_agents (mission TEXT NOT NULL, batch TEXT NOT NULL, agent TEXT NOT NULL, PRIMARY KEY (mission, batch, agent));
CREATE TABLE IF NOT EXISTS batch_snapshot (mission TEXT NOT NULL, batch TEXT NOT NULL, claim TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (mission, batch, claim));
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY, mission TEXT NOT NULL, thread TEXT NOT NULL, sender TEXT NOT NULL, recipient TEXT NOT NULL, intent TEXT NOT NULL,
  content TEXT NOT NULL, evidence TEXT NOT NULL, reply_expected INTEGER NOT NULL, expires INTEGER NOT NULL, task TEXT,
  read INTEGER NOT NULL, expired INTEGER NOT NULL, seq INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS threads (mission TEXT NOT NULL, id TEXT NOT NULL, state TEXT NOT NULL, PRIMARY KEY (mission, id));
`

export const TABLES = ['events', 'goals', 'agents', 'tasks', 'leases', 'activations', 'observations', 'signals', 'population', 'sessions', 'decisions', 'claims', 'claim_history',
  'evidence', 'links', 'batches', 'batch_tasks', 'batch_agents', 'batch_snapshot', 'messages', 'threads']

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
  // The version is read before anything is written: a database of another schema is left exactly as it was.
  const found = Number(retry(() => db.prepare('PRAGMA user_version').get())?.user_version)
  if (found > SCHEMA_VERSION) { db.close(); throw new Error(`this database has schema ${found}, made by a newer MYRMIND; this one reads schema ${SCHEMA_VERSION}. Update MYRMIND: nothing was changed.`) }
  if (found && found < SCHEMA_VERSION) { db.close(); throw new Error(`this database has schema ${found}; it must be migrated to ${SCHEMA_VERSION} first (after a backup).`) }
  retry(() => db.exec('PRAGMA journal_mode = WAL'))
  db.exec('PRAGMA synchronous = FULL')
  retry(() => db.exec(SCHEMA))
  retry(() => db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`))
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
