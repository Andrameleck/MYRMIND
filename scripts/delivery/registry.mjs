// The LOCAL delivery registry: where it is, how a record is written into it (idempotent, never overwriting), and what it says about one archive.
// Nothing here touches the repository, commits, pushes, installs or publishes. Procedure: docs/idees/integration-registre-livraison-proposition.md, docs/technical/delivery-records.md.
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep, win32, posix } from 'node:path'
import { homedir } from 'node:os'
import { fileNameOf, readRecords, validateSet, validateRecord, writeRecord } from './records.mjs'

export const OVERRIDE_VARIABLE = 'MYRMIND_DELIVERIES_HOME'
const NAME = 'myrmind-deliveries'

/**
 * Where the local registry is. Order: (1) the override variable, which must be an absolute path; (2) the platform's user-data standard location; (3) otherwise an explicit failure, never a guess.
 *  - Linux (and other Unix): `$XDG_DATA_HOME/myrmind-deliveries` when XDG_DATA_HOME is set to an ABSOLUTE path (a relative value is ignored, as the XDG Base Directory specification requires), else `~/.local/share/myrmind-deliveries`.
 *  - macOS: `~/Library/Application Support/myrmind-deliveries`.   - Windows: `%LOCALAPPDATA%\myrmind-deliveries` (no fallback to the profile folder: an absent LOCALAPPDATA is a failure).
 * The engine's own data resolution (`MYRMIND_HOME`, `~/.local/share/myrmind`) is not read nor changed here. @param {{env?: Record<string,string|undefined>, platform?: string, home?: string}} o
 */
export function resolveRegistry({ env = process.env, platform = process.platform, home = homedir() } = {}) {
  const abs = platform === 'win32' ? win32.isAbsolute : posix.isAbsolute
  const j = platform === 'win32' ? win32.join : posix.join
  if (env[OVERRIDE_VARIABLE] !== undefined && env[OVERRIDE_VARIABLE] !== '') {
    if (!abs(env[OVERRIDE_VARIABLE])) throw new Error(`registry: ${OVERRIDE_VARIABLE} must be an absolute path, got ${JSON.stringify(env[OVERRIDE_VARIABLE])}`)
    return { dir: env[OVERRIDE_VARIABLE], source: 'override' }
  }
  if (platform === 'win32') {
    if (env.LOCALAPPDATA && abs(env.LOCALAPPDATA)) return { dir: j(env.LOCALAPPDATA, NAME), source: 'LOCALAPPDATA' }
    throw new Error(`registry: no reliable location on Windows (LOCALAPPDATA is not an absolute path): set ${OVERRIDE_VARIABLE}`)
  }
  if (!home || !abs(home)) throw new Error(`registry: no reliable home folder: set ${OVERRIDE_VARIABLE}`)
  if (platform === 'darwin') return { dir: j(home, 'Library', 'Application Support', NAME), source: 'macOS standard' }
  if (env.XDG_DATA_HOME && abs(env.XDG_DATA_HOME)) return { dir: j(env.XDG_DATA_HOME, NAME), source: 'XDG_DATA_HOME' }
  return { dir: j(home, '.local', 'share', NAME), source: 'default' }
}

/** Is `child` the same as, or inside, `parent`? A name that merely starts with two dots (`..example`) is a child, not a parent: only the component `..` goes up. */
export function isInside(child, parent) {
  const rel = relative(parent, child)
  return rel === '' || (rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel))
}

/** The registry must be outside the repository and outside every folder the user-data fingerprint covers (`forbidden`): the folder itself, a descendant and an ancestor are all refused (symbolic links followed). */
export function assertOutside(dir, forbidden) {
  // the real path of the deepest existing ancestor (a symlink in the middle is followed), then the rest as written
  const real = p => { let a = resolve(p), rest = []; for (;;) { try { return join(realpathSync(a), ...rest) } catch { const up = dirname(a); if (up === a) return resolve(p); rest.unshift(basename(a)); a = up } } }
  const d = real(dir)
  for (const f of forbidden.filter(Boolean)) {
    const r = real(f)
    if (isInside(d, r)) throw new Error(`registry: ${dir} is inside ${f}, which must not hold delivery records`)
    if (isInside(r, d)) throw new Error(`registry: ${dir} contains ${f}, which must not be inside the delivery registry`)
  }
}

/**
 * Write a record, idempotently. The same record already present (same file name, same bytes) is "already-present"; a file of that name with other content, or an unreadable one, STOPS.
 * @returns {'written'|'already-present'}
 */
export function putRecord(dir, record) {
  const bad = validateRecord(record); if (bad.length) throw new Error(`registry: the record is not sound: ${bad.join('; ')}`)
  const path = join(dir, fileNameOf(record))
  if (existsSync(path)) {
    let text; try { text = readFileSync(path, 'utf8') } catch (e) { throw new Error(`registry: ${path} exists and can not be read: ${e.message}`) }
    if (text === JSON.stringify(record, null, 2) + '\n') return 'already-present'
    throw new Error(`registry: ${path} exists with different content: it is never overwritten`)
  }
  writeRecord(dir, record, { priv: true })   // 0700 folders / 0600 files for what is created now; an existing folder keeps its mode
  return 'written'
}

/** What the registry says about one archive, read back and validated: its build record and its install records. The state of a delivery is deduced from this, not from a separate flag. */
export function stateOf(dir, archiveSha256) {
  if (!existsSync(dir)) return { build: null, attempts: [], installs: [], problems: [] }
  const rows = readRecords(dir)
  const problems = validateSet(rows.map(r => r.record), rows.map(r => r.file))
  const mine = rows.map(r => r.record).filter(r => r?.artifact?.archiveSha256 === archiveSha256)
  return { build: mine.find(r => r.kind === 'build') ?? null, attempts: mine.filter(r => r.kind === 'attempt'), installs: mine.filter(r => r.kind === 'install'), problems }
}

/** Looser than owner-only on a folder that already existed (not changed here; reported). `null` where modes mean nothing (Windows) or the folder does not exist. */
export function looseMode(dir, platform = process.platform) {
  if (platform === 'win32') return null
  try { const m = statSync(dir).mode & 0o777; return m & 0o077 ? m.toString(8) : null } catch { return null }
}

const RANK = { complete: 0, 'data-unverified': 1, 'data-changed': 2 }   // the worse outcome wins a tie
/** The outcome of the install events of ONE run, from the latest (at the same second the worst): complete, data-changed or data-unverified; `evidence` tells how the data was judged. */
function outcomeOf(installs) {
  if (!installs.length) return null
  const o = r => r.userData.unchanged === true ? 'complete' : r.userData.unchanged === false ? 'data-changed' : 'data-unverified'
  const latest = installs.reduce((a, b) => b.createdAt > a.createdAt || (b.createdAt === a.createdAt && RANK[o(b)] > RANK[o(a)]) ? b : a)
  return { state: o(latest), evidence: latest.userData.source === 'declared' ? 'declared by a person' : latest.userData.source === 'automated-fingerprint' ? 'automated fingerprint comparison' : 'recorded without a source', install: latest }
}

/**
 * Two things, kept apart. HISTORY: every delivery attempt of the archive with its outcome, oldest first, never rewritten. CURRENT: the latest attempt (an `attempt` record, begun by `deliver.sh` BEFORE the installation).
 * An attempt with no install event of its run is `attempt-unfinished` (interrupted, failed before or after the installation, or its record not yet written); an older success is never a proof for a newer attempt. Install events
 * are tied to their attempt by `notes.run`; a regularisation names the attempt it concerns with the same key. At the same second the worse of two attempts is the current one. An archive with NO attempt record (older records, or only
 * manual regularisations) falls back to its latest install event.
 *  - `none`, `build-recorded`, `attempt-unfinished`, `data-changed`, `data-unverified` (installation declared, the data not verified), `complete` (the current attempt's latest event says the data is unchanged), `incomplete` (registry unsound).
 * An install event is a declaration by the script (automated fingerprint comparison) or a person; the registry does not prove that an installation took place. A version number alone never says the data is unchanged.
 */
export function deliveryState(state) {
  if (state.problems.length) return { state: 'incomplete', why: 'the registry is not sound', history: [] }
  if (!state.build) return { state: 'none', history: [] }
  const installs = state.installs ?? [], attempts = state.attempts ?? []
  const history = attempts.map(a => ({ run: a.run, at: a.createdAt, outcome: outcomeOf(installs.filter(i => i.notes?.run === a.run))?.state ?? 'attempt-unfinished' })).sort((a, b) => a.at < b.at ? -1 : a.at > b.at ? 1 : a.run < b.run ? -1 : 1)
  if (!attempts.length) {
    const o = outcomeOf(installs)
    return o ? { state: o.state, evidence: o.evidence, install: o.install, history: [] } : { state: 'build-recorded', history: [] }
  }
  const BAD = { 'attempt-unfinished': 3, 'data-changed': 2, 'data-unverified': 1, complete: 0 }
  const latestAt = history.reduce((m, h) => h.at > m ? h.at : m, '')
  const current = history.filter(h => h.at === latestAt).reduce((a, b) => BAD[b.outcome] > BAD[a.outcome] ? b : a)
  const o = outcomeOf(installs.filter(i => i.notes?.run === current.run))
  return { state: current.outcome, current, ...(o ? { evidence: o.evidence, install: o.install } : {}), history }
}
