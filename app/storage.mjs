// Where the memory of a project lives, and who decided so. The memory belongs to the project, not to the installation of
// the extension: either in <project>/.myrmind (with the user's consent) or, failing that, in a folder of the user's own
// machine keyed by the identity of the project. Nothing is created in a project without a recorded consent. No path of the
// project is written into the data: a project that moves keeps its memory.
import { createHash, randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, statSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { SCHEMA_VERSION } from '../core/db.mjs'

export const FORMAT = 1
export const CHOICES = ['project', 'external', 'later']
export const GIT_POLICIES = ['private', 'share', 'none']
// What never goes to a shared repository: the database and what holds raw journals, sessions, caches and copies.
export const PRIVATE_PATHS = ['scratch', 'forum', 'wiki', 'current', 'core.sqlite', 'core.sqlite-wal', 'core.sqlite-shm', 'runs', 'backup', 'backup-risk', 'backups', 'sessions.json', 'tmp']
const REGISTRY = 2
class NewerError extends Error {}
const MARK = '# MYRMIND: managed file'

/** The user's own folder for MYRMIND, outside every project and outside the extension's installation. */
export const home = () => process.env.MYRMIND_HOME ?? join(homedir(), '.local', 'share', 'myrmind')
const registryFile = () => join(home(), 'projects.json')

function readRegistry() {
  try {
    const found = JSON.parse(readFileSync(registryFile(), 'utf8'))
    if (found && typeof found === 'object' && found.projects && typeof found.projects === 'object') {
      if (Number(found.version) > REGISTRY) throw new NewerError(`storage: the registry of projects was written by a newer MYRMIND (version ${found.version}); update MYRMIND: nothing was changed`)
      return found
    }
  } catch (error) {
    if (error instanceof NewerError) throw error
    // A damaged registry is set aside, never overwritten silently.
    if (existsSync(registryFile())) { try { renameSync(registryFile(), `${registryFile()}.damaged-${Date.now()}`) } catch {} }
  }
  return { version: REGISTRY, projects: {} }
}
function writeRegistry(value) {
  mkdirSync(home(), { recursive: true, mode: 0o700 })
  const tmp = `${registryFile()}.${process.pid}.tmp`
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 })
  renameSync(tmp, registryFile())
}

/**
 * Four things are kept apart, so that nothing merges silently:
 *  - the memory's identity (a persistent UUID, `u-…`): what the data belongs to, written in the registry and in store.json;
 *  - the identity of this working copy: its real path, recorded with the memory it uses;
 *  - the remote repository and the first commit: only hints, used to suggest a memory to link, never to choose one;
 *  - the physical place of the data: <project>/.myrmind or a folder of the user's machine.
 * Two clones of a repository have the same first commit and the same remote and are still two projects.
 */
const newId = () => `u-${randomUUID()}`
const realOf = workspace => realpathSync(workspace)
const readMeta = real => { try { const m = JSON.parse(readFileSync(join(real, '.myrmind', 'store.json'), 'utf8')); return typeof m?.id === 'string' ? m : null } catch { return null } }
const git = (real, ...args) => { try { return execFileSync('git', ['-C', real, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() } catch { return '' } }
/** The hints of a working copy: first commit and remote (a hash: a URL may carry a login). */
export function hints(workspace) {
  const real = realOf(workspace)
  const root = git(real, 'rev-list', '--max-parents=0', 'HEAD').split('\n')[0]
  const remote = git(real, 'config', '--get', 'remote.origin.url').replace(/(\.git)?\/?$/, '').replace(/^[a-z+]+:\/\/([^@/]+@)?/i, '').replace(/^[^@]+@/, '').replace(':', '/').toLowerCase()
  return { firstCommit: /^[0-9a-f]{40}$/.test(root) ? root.slice(0, 16) : null, remote: remote ? createHash('sha256').update(remote).digest('hex').slice(0, 16) : null }
}
/** The identity an earlier version gave: the first commit, or the folder. */
const earlierId = real => { const { firstCommit } = hints(real); return firstCommit ? `g-${firstCommit}` : `p-${createHash('sha256').update(real).digest('hex').slice(0, 16)}` }

/** Which memory this working copy uses, if any. A copy of a folder (a clone, a duplicate) never takes the memory of the
 *  original while the original is still there; a folder that moved takes its memory along. */
function entryOf(workspace) {
  const real = realOf(workspace)
  const registry = readRegistry()
  for (const [id, entry] of Object.entries(registry.projects)) if (entry.path === real) return { id, entry, duplicate: null }
  const meta = readMeta(real)
  if (meta) {
    const entry = registry.projects[meta.id]
    const there = entry?.path && entry.path !== real && existsSync(entry.path) && (() => { try { return realpathSync(entry.path) !== real } catch { return false } })()
    if (there) return { id: null, entry: null, duplicate: meta.id }
    if (entry) { registry.projects[meta.id] = { ...entry, path: real }; writeRegistry(registry); return { id: meta.id, entry: registry.projects[meta.id], duplicate: null } }
    return { id: meta.id, entry: null, duplicate: null }
  }
  const earlier = earlierId(real)
  const entry = registry.projects[earlier]
  if (entry && !entry.path) { registry.projects[earlier] = { ...entry, path: real }; writeRegistry(registry); return { id: earlier, entry: registry.projects[earlier], duplicate: null } }
  return { id: null, entry: null, duplicate: null }
}

/** The memory this working copy uses, or null while none has been decided. */
export const projectId = workspace => entryOf(workspace).id

/** What the user decided for this project: 'project', 'external', 'later', or null (not asked yet). */
export function decision(workspace) {
  const { id, entry, duplicate } = entryOf(workspace)
  // A data folder that carries its own identity file was made with a consent: a project that moved keeps it.
  const inferred = !entry && id !== null
  return { id, choice: inferred ? 'project' : CHOICES.includes(entry?.choice) ? entry.choice : null, git: GIT_POLICIES.includes(entry?.git) ? entry.git : 'private', since: entry?.since ?? null,
    duplicate, copy: { path: realOf(workspace), ...hints(workspace) } }
}

/** Data an earlier version left in the project, with no decision of the user: its wiki, its database. */
export function legacy(workspace) {
  const dir = join(workspace, '.myrmind')
  if (!existsSync(dir)) return null
  const core = existsSync(join(dir, 'core.sqlite'))
  const wiki = existsSync(join(dir, 'wiki')) || existsSync(join(dir, 'current'))
  return core || wiki ? { dir, core, wiki } : null
}

/** @param {string} workspace @param {string} choice @param {{git?: string}} [options] */
export function choose(workspace, choice, { git: policy } = {}) {
  need(CHOICES.includes(choice), `storage: unknown choice: ${choice}`)
  need(policy === undefined || GIT_POLICIES.includes(policy), `storage: unknown git policy: ${policy}`)
  const found = entryOf(workspace)
  const id = found.id ?? newId()
  const registry = readRegistry()
  const before = registry.projects[id] ?? {}
  registry.projects[id] = { ...before, choice, git: policy ?? before.git ?? 'private', since: new Date().toISOString(), name: String(workspace).split('/').filter(Boolean).at(-1) ?? '', path: realOf(workspace), ...hints(workspace) }
  writeRegistry(registry)
  return decision(workspace)
}

/** Forget the decision: the user will be asked again. Nothing is deleted, and the memory keeps its identity. */
export function forget(workspace) {
  const { id } = entryOf(workspace)
  const registry = readRegistry()
  if (id && registry.projects[id]) { delete registry.projects[id].choice; writeRegistry(registry) }
}

/** Where the data of this project is, or null when no location has been authorised. */
export function locate(workspace) {
  const { id, choice } = decision(workspace)
  if (choice === 'project') return { id, mode: 'project', dir: join(workspace, '.myrmind') }
  // Postponed is not refused: the project works, its data kept outside the repository until the user decides.
  if (choice === 'external' || choice === 'later') return { id, mode: 'external', dir: externalDir(id) }
  return null
}
export const externalDir = id => join(home(), 'projects', id)
/** The homes of the clients (Codex, Claude): they may hold a login, so they are never in a project. */
export const clientsDir = id => join(home(), 'clients', id)

/** Creates the folder of an authorised location, and nothing else. */
export function ensureStore(workspace) {
  const loc = locate(workspace)
  if (!loc) throw new Error('storage: no location for the data of this project is authorised; MYRMIND creates nothing in a project without your consent')
  mkdirSync(loc.dir, { recursive: true, mode: 0o700 })
  const dir = loc.dir
  const meta = join(dir, 'store.json')
  if (!existsSync(meta)) writeFileSync(meta, `${JSON.stringify({ format: FORMAT, id: loc.id, schema: SCHEMA_VERSION, created: new Date().toISOString() }, null, 2)}\n`)
  else {
    const found = JSON.parse(readFileSync(meta, 'utf8'))
    need(Number(found.format) <= FORMAT, `storage: this folder was made by a newer MYRMIND (format ${found.format}); update MYRMIND: nothing was changed`)
    // A folder copied from another working copy, or made under an earlier identity: it now belongs to this memory.
    if (found.id !== loc.id) writeFileSync(meta, `${JSON.stringify({ ...found, id: loc.id, copiedFrom: found.id }, null, 2)}\n`)
  }
  if (loc.mode === 'project') applyGitPolicy(workspace)
  return loc
}

/** The Git rules inside the data folder. The project's own .gitignore is never touched. */
export function applyGitPolicy(workspace) {
  const loc = locate(workspace)
  if (!loc || loc.mode !== 'project') return
  const file = join(loc.dir, '.gitignore')
  const { git } = decision(workspace)
  const ours = existsSync(file) && readFileSync(file, 'utf8').startsWith(MARK)
  if (git === 'none') { if (ours) rmSync(file); return }
  if (existsSync(file) && !ours) return // someone wrote it: left as it is
  const body = git === 'share'
    ? `${MARK}: knowledge and project configuration are shared, everything else stays private\n/*\n!/.gitignore\n!/store.json\n!/config.json\n!/knowledge/\n!/knowledge/**\n`
    : `${MARK}: nothing here is shared\n*\n`
  writeFileSync(file, body)
}

/** What Git would take of the data: a warning for each private file that is not ignored or already tracked. */
export function gitExposure(workspace) {
  const loc = locate(workspace)
  const out = { repo: false, mode: loc?.mode ?? null, policy: decision(workspace).git, exposed: /** @type {string[]} */ ([]) }
  if (!loc || loc.mode !== 'project') return out
  const git = (...args) => { try { execFileSync('git', ['-C', workspace, ...args], { stdio: ['ignore', 'pipe', 'ignore'] }); return 0 } catch (e) { return /** @type {any} */ (e).status ?? 2 } }
  if (git('rev-parse', '--git-dir') !== 0) return out
  out.repo = true
  for (const name of PRIVATE_PATHS) {
    if (!existsSync(join(loc.dir, name))) continue
    const path = `.myrmind/${name}`
    const tracked = (() => { try { return execFileSync('git', ['-C', workspace, 'ls-files', '--', path], { encoding: 'utf8' }).trim().length > 0 } catch { return false } })()
    if (tracked || git('check-ignore', '-q', '--', path) !== 0) out.exposed.push(name)
  }
  return out
}

/** Memories that no working copy claims any more (a project moved, a folder renamed, a registry restored): the ones this
 *  project may be linked to. The hints only order the list; nothing is linked without the user's word. */
export function candidates(workspace) {
  const mine = decision(workspace)
  const { projects } = readRegistry()
  return Object.entries(projects)
    .filter(([id, e]) => id !== mine.id && (!e.path || !existsSync(e.path)) && existsSync(join(externalDir(id), 'core.sqlite')))
    .map(([id, e]) => ({ id, name: e.name ?? '', path: e.path ?? null, since: e.since ?? null, sameRemote: !!mine.copy.remote && e.remote === mine.copy.remote,
      sameFirstCommit: !!mine.copy.firstCommit && e.firstCommit === mine.copy.firstCommit, sameName: e.name === String(workspace).split('/').filter(Boolean).at(-1) }))
    .sort((a, b) => (+b.sameRemote - +a.sameRemote) || (+b.sameFirstCommit - +a.sameFirstCommit) || (+b.sameName - +a.sameName))
}

/**
 * This working copy takes up a memory that nobody claims. What it had of its own is set aside first, never deleted:
 * it replaces nothing without `replace`, and with it, only after the copy kept in `replaced/`.
 * @param {string} workspace @param {string} from @param {{replace?: boolean}} [options]
 */
export function relink(workspace, from, { replace = false } = {}) {
  const wanted = candidates(workspace).find(c => c.id === from)
  need(wanted, 'storage: that memory is not available to link (unknown, or still used by a working copy that exists)')
  const mine = entryOf(workspace)
  const registry = readRegistry()
  const own = mine.id && mine.id !== from ? externalDir(mine.id) : null
  const inProject = existsSync(join(workspace, '.myrmind', 'core.sqlite')) && decision(workspace).choice === 'project'
  const hasOwn = (own && existsSync(join(own, 'core.sqlite'))) || inProject
  need(!hasOwn || replace, 'storage: this project already has memory of its own; linking another replaces it: confirm to go on (a copy is kept)')
  if (hasOwn) {
    const kept = join(home(), 'replaced', `${mine.id ?? 'project'}-${new Date().toISOString().replace(/[^0-9]/g, '').slice(0, 17)}`)
    mkdirSync(kept, { recursive: true, mode: 0o700 })
    if (own && existsSync(own)) cpSync(own, kept, { recursive: true })
    if (inProject) cpSync(join(workspace, '.myrmind'), join(kept, 'project'), { recursive: true })
  }
  // The entry of the memory taken up now belongs to this working copy; the one it had before no longer points at it.
  if (mine.id && mine.id !== from) delete registry.projects[mine.id]
  registry.projects[from] = { ...registry.projects[from], choice: 'external', since: new Date().toISOString(), path: realOf(workspace), ...hints(workspace), name: String(workspace).split('/').filter(Boolean).at(-1) ?? '' }
  writeRegistry(registry)
  const meta = join(externalDir(from), 'store.json')
  if (existsSync(meta)) writeFileSync(meta, `${JSON.stringify({ ...JSON.parse(readFileSync(meta, 'utf8')), id: from }, null, 2)}\n`)
  try { chmodSync(externalDir(from), 0o700) } catch {}
  return from
}

const manifestOf = dir => { const out = new Map(); const walk = (d, rel = '') => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) walk(p, `${rel}${e.name}/`); else if (e.isFile()) out.set(`${rel}${e.name}`, createHash('sha256').update(readFileSync(p)).digest('hex')) } }; walk(dir); return out }

/** What an earlier version kept in hidden folders of the project, copied once into the memory (verified; the original is never
 *  removed): .scratch/ (tickets, specs, logs) and .forum/ (raw discussions) go to scratch/ and forum/. Nothing is done for a
 *  folder once its destination exists, or without an authorised memory. */
export const INTERNAL = [['.scratch', 'scratch'], ['.forum', 'forum']]
export function adoptInternal(workspace) {
  const loc = locate(workspace)
  const done = []
  if (!loc) return { copied: [] }
  for (const [old, name] of INTERNAL) {
    const from = join(workspace, old)
    const to = join(loc.dir, name)
    if (!existsSync(from) || !statSync(from).isDirectory() || existsSync(to)) continue
    mkdirSync(loc.dir, { recursive: true, mode: 0o700 })
    cpSync(from, to, { recursive: true })
    const a = manifestOf(from)
    const b = manifestOf(to)
    if (a.size !== b.size || ![...a].every(([k, v]) => b.get(k) === v)) { rmSync(to, { recursive: true, force: true }); throw new Error(`storage: the copy of ${old}/ does not match the original; the original is intact and the copy was removed`) }
    done.push({ from: old, to: name, files: a.size })
  }
  return { copied: done }
}
export const adoptScratch = adoptInternal

/** What an earlier version left in <project>/.myrmind, copied to this project's memory and verified; nothing is removed. */
export function adoptLegacy(workspace) {
  const found = need(legacy(workspace), 'storage: there is no earlier data in this project')
  const loc = ensureStore(workspace)
  need(loc.mode === 'external', 'storage: the data already is in the project')
  const manifest = manifestOf
  const copied = []
  for (const name of ['wiki', 'current', 'knowledge', 'config.json']) {
    const from = join(found.dir, name)
    if (!existsSync(from)) continue
    const to = join(loc.dir, name)
    if (existsSync(to)) continue // what is already in the memory wins; the original stays where it is
    cpSync(from, to, { recursive: true })
    copied.push(name)
  }
  // Every copied file must match its original: otherwise the copy is removed and the original is intact.
  for (const name of copied) {
    const same = statSync(join(found.dir, name)).isDirectory()
      ? (() => { const a = manifest(join(found.dir, name)); const b = manifest(join(loc.dir, name)); return a.size === b.size && [...a].every(([k, v]) => b.get(k) === v) })()
      : readFileSync(join(found.dir, name), 'utf8') === readFileSync(join(loc.dir, name), 'utf8')
    if (!same) { for (const n of copied) rmSync(join(loc.dir, n), { recursive: true, force: true }); throw new Error('storage: the copy does not match the original; the original is intact and the copy was removed') }
  }
  return { copied, database: found.core }
}

/** @template T @param {T} ok @param {string} why @returns {NonNullable<T>} */
function need(ok, why) { if (!ok) throw new Error(why); return /** @type {any} */ (ok) }
