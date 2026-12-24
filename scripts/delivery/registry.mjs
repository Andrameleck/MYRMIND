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
  if (!existsSync(dir)) return { build: null, installs: [], problems: [] }
  const rows = readRecords(dir)
  const problems = validateSet(rows.map(r => r.record), rows.map(r => r.file))
  const mine = rows.map(r => r.record).filter(r => r?.artifact?.archiveSha256 === archiveSha256)
  return { build: mine.find(r => r.kind === 'build') ?? null, installs: mine.filter(r => r.kind === 'install'), problems }
}

/** Looser than owner-only on a folder that already existed (not changed here; reported). `null` where modes mean nothing (Windows) or the folder does not exist. */
export function looseMode(dir, platform = process.platform) {
  if (platform === 'win32') return null
  try { const m = statSync(dir).mode & 0o777; return m & 0o077 ? m.toString(8) : null } catch { return null }
}

/**
 * The state of a delivery, deduced from the records of ONE archive, never from a separate flag. The LATEST install event decides (later `createdAt`; at the same second the worst one, so a failure is never
 * hidden): an old success never masks a later failure, and a later verified installation does supersede an earlier failed one (the failure stays in the history).
 *  - `none`: no build record.  - `build-recorded`: build recorded, no install event.  - `data-changed`: the latest install declares the data changed (a finding of failure; never "complete").
 *  - `complete`: build recorded AND the latest install declares the data unchanged AND the registry is sound.  - `incomplete`: the registry has problems (nothing can be claimed).
 * An install event is a DECLARATION by the script or the person who wrote it (`notes.origin`: `deliver.sh` or `regularisation`); the registry does not prove that the installation took place.
 */
export function deliveryState(state) {
  if (state.problems.length) return { state: 'incomplete', why: 'the registry is not sound' }
  if (!state.build) return { state: 'none' }
  if (!state.installs.length) return { state: 'build-recorded' }
  const latest = state.installs.reduce((a, b) => b.createdAt > a.createdAt || (b.createdAt === a.createdAt && a.userData.unchanged && !b.userData.unchanged) ? b : a)
  return latest.userData.unchanged ? { state: 'complete', install: latest } : { state: 'data-changed', install: latest }
}
