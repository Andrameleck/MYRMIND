// Where the memory of a project lives, and who decided so. The memory belongs to the project, not to the installation of
// the extension: either in <project>/.myrmind (with the user's consent) or, failing that, in a folder of the user's own
// machine keyed by the identity of the project. Nothing is created in a project without a recorded consent. No path of the
// project is written into the data: a project that moves keeps its memory.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { SCHEMA_VERSION } from '../core/db.mjs'

export const FORMAT = 1
export const CHOICES = ['project', 'external', 'later']
export const GIT_POLICIES = ['private', 'share', 'none']
// What never goes to a shared repository: the database and what holds raw journals, sessions, caches and copies.
export const PRIVATE_PATHS = ['core.sqlite', 'core.sqlite-wal', 'core.sqlite-shm', 'runs', 'backup', 'backups', 'sessions.json', 'tmp']
const MARK = '# MYRMIND: managed file'

/** The user's own folder for MYRMIND, outside every project and outside the extension's installation. */
export const home = () => process.env.MYRMIND_HOME ?? join(homedir(), '.local', 'share', 'myrmind')
const registryFile = () => join(home(), 'projects.json')

function readRegistry() {
  try {
    const found = JSON.parse(readFileSync(registryFile(), 'utf8'))
    if (found && typeof found === 'object' && found.projects && typeof found.projects === 'object') return found
  } catch (error) {
    // A damaged registry is set aside, never overwritten silently.
    if (existsSync(registryFile())) { try { renameSync(registryFile(), `${registryFile()}.damaged-${Date.now()}`) } catch {} }
  }
  return { version: 1, projects: {} }
}
function writeRegistry(value) {
  mkdirSync(home(), { recursive: true, mode: 0o700 })
  const tmp = `${registryFile()}.${process.pid}.tmp`
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 })
  renameSync(tmp, registryFile())
}

/** A stable identity: the first commit of a Git project (it survives a move and a clone), else a hash of the folder. */
export function projectId(workspace) {
  const real = realpathSync(workspace)
  try {
    const root = execFileSync('git', ['-C', real, 'rev-list', '--max-parents=0', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim().split('\n')[0]
    if (/^[0-9a-f]{40}$/.test(root)) return `g-${root.slice(0, 16)}`
  } catch {}
  return `p-${createHash('sha256').update(real).digest('hex').slice(0, 16)}`
}

/** What the user decided for this project: 'project', 'external', 'later', or null (not asked yet). */
export function decision(workspace) {
  const id = projectId(workspace)
  const entry = readRegistry().projects[id]
  // A data folder that carries its own identity file was made with a consent: a project that moved keeps it.
  const inferred = !entry && existsSync(join(workspace, '.myrmind', 'store.json'))
  return { id, choice: inferred ? 'project' : CHOICES.includes(entry?.choice) ? entry.choice : null, git: GIT_POLICIES.includes(entry?.git) ? entry.git : 'private', since: entry?.since ?? null }
}

/** An existing data folder of a project that never recorded a decision (made before consent existed). */
export function legacy(workspace) {
  const dir = join(workspace, '.myrmind')
  return existsSync(join(dir, 'core.sqlite')) ? dir : null
}

/** @param {string} workspace @param {string} choice @param {{git?: string}} [options] */
export function choose(workspace, choice, { git } = {}) {
  need(CHOICES.includes(choice), `storage: unknown choice: ${choice}`)
  need(git === undefined || GIT_POLICIES.includes(git), `storage: unknown git policy: ${git}`)
  const id = projectId(workspace)
  const registry = readRegistry()
  const before = registry.projects[id] ?? {}
  registry.projects[id] = { ...before, choice, git: git ?? before.git ?? 'private', since: new Date().toISOString(), name: String(workspace).split('/').filter(Boolean).at(-1) ?? '' }
  writeRegistry(registry)
  return decision(workspace)
}

/** Forget the decision: the user will be asked again. Nothing is deleted. */
export function forget(workspace) {
  const id = projectId(workspace)
  const registry = readRegistry()
  delete registry.projects[id]
  writeRegistry(registry)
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

/** Gives a project's external data a new identity: after a non-Git project has moved, its memory follows. */
export function relink(workspace, oldId) {
  const id = projectId(workspace)
  need(oldId !== id, 'storage: it is already this project')
  const from = externalDir(oldId)
  const to = externalDir(id)
  need(existsSync(join(from, 'core.sqlite')), 'storage: no data under that identity')
  need(!existsSync(join(to, 'core.sqlite')), 'storage: this project already has data of its own')
  mkdirSync(join(home(), 'projects'), { recursive: true, mode: 0o700 })
  if (existsSync(to)) rmSync(to, { recursive: true })
  renameSync(from, to)
  const meta = join(to, 'store.json')
  const info = JSON.parse(readFileSync(meta, 'utf8'))
  writeFileSync(meta, `${JSON.stringify({ ...info, id }, null, 2)}\n`)
  try { chmodSync(to, 0o700) } catch {}
  return id
}

function need(ok, why) { if (!ok) throw new Error(why) }
