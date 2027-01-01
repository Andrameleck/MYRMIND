// What the user configures once for every project: providers (subscription accounts and API servers), models, the
// orchestrator, the permission level. One file, ~/.config/myrmind/config.json, with no secret in it (a key goes to the key
// store, app/keys.mjs). The single core reads it as `accesses`. The file of the original extension is read to migrate, never
// changed or removed.
import { CLAUDE_SUBSCRIPTION_CLOSED } from '../adapters/claude-access.mjs'
import { CODEX_TOOLS_OFFERED } from '../adapters/codex-access.mjs'
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { storeTyped, userDir } from './keys.mjs'
import { PROFILES } from '../core/autonomy.mjs'

export const VERSION = 1
export const TYPES = ['claude', 'codex', 'openai']
export const PROTOCOLS = ['openai-completions', 'openai-responses', 'anthropic-messages', 'google-generative-ai']
export const EFFORTS = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra']
export const MODES = ['agent', 'subagents', 'squad', 'hive']
export const PERMISSIONS = ['project', 'auto', 'full']
export const COSTS = ['free', 'low', 'medium', 'high']
/** What MYRMIND may do without asking (#149). Chosen by the person; else read from what they had, never wider than it was:
 *  `auto` and `full` were asked for with consent and MYRMIND already wrote and checked without asking; `project`, the default, and
 *  a plan always to approve become "ask". */
export function profileOf(config, approval) {
  if (PROFILES.includes(config?.profile)) return { profile: /** @type {import('../core/autonomy.mjs').Profile} */ (config.profile), derived: false }
  const wide = ['auto', 'full'].includes(config?.permissions) && approval !== 'always'
  return { profile: /** @type {import('../core/autonomy.mjs').Profile} */ (wide ? 'autonomous' : 'confirm'), derived: true }
}
/** What each old permission level allows now: never wider than before (see docs/matrice-parite.md). Unknown: managed only. */
export const MODALITIES = { project: ['managed'], auto: ['managed', 'hybrid'], full: ['managed', 'hybrid', 'native'] }
export const modalitiesOf = level => MODALITIES[/** @type {keyof typeof MODALITIES} */ (level)] ?? ['managed']

export const configFile = () => join(userDir(), 'config.json')
const expand = p => String(p ?? '').replace(/^~(?=[\\/]|$)/, homedir())
const SECRETISH = /sk-[A-Za-z0-9_-]{16,}|BEGIN [A-Z ]*PRIVATE KEY|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/

function text(v, what) { if (typeof v !== 'string' || !v.trim()) throw new Error(`${what} is required`) }

/** @param {any} config */
export function validate(config) {
  if (!config || typeof config !== 'object') throw new Error('configuration: an object')
  if (SECRETISH.test(JSON.stringify(config))) throw new Error('configuration: it holds something that looks like a key; keys go to the key store, the configuration keeps the name of the variable')
  const o = config.orchestrator ?? {}
  if (o.effort !== undefined && !EFFORTS.includes(o.effort)) throw new Error(`effort: ${EFFORTS.join(', ')}`)
  if (o.mode !== undefined && !MODES.includes(o.mode)) throw new Error('mode: agent, subagents, squad or hive')
  if (o.routing !== undefined && !['adaptive', 'first', 'multi', 'fixed'].includes(o.routing)) throw new Error('routing: adaptive, first, multi or fixed')
  if (o.modality !== undefined && !['auto', 'managed', 'hybrid', 'native'].includes(o.modality)) throw new Error('modality: auto, managed, hybrid or native')
  if (o.lean !== undefined && typeof o.lean !== 'boolean') throw new Error('lean: true or false')
  if (o.policy !== undefined && (typeof o.policy !== 'string' || o.policy.length > 6000)) throw new Error('policy: a text of at most 6000 characters')
  if (config.profile !== undefined && !PROFILES.includes(config.profile)) throw new Error(`profile: ${PROFILES.join(', ')}`)
  if (config.permissions !== undefined && !PERMISSIONS.includes(config.permissions)) throw new Error(`permissions: ${PERMISSIONS.join(', ')}`)
  const unique = (id, seen) => {
    if (!/^[a-z][a-z0-9-]{1,30}$/.test(String(id))) throw new Error(`invalid identifier: "${id}" (lowercase, digits, dashes)`)
    if (seen.has(id) || ['spawn', 'fork', 'claude-cli', 'orchestrator', 'user', 'engine'].includes(id)) throw new Error(`identifier already used: ${id}`)
  }
  const providers = new Map()
  for (const p of config.providers ?? []) {
    unique(p.id, providers)
    if (!TYPES.includes(p.type)) throw new Error(`unknown type: ${p.type}`)
    if (p.type === 'openai') {
      if (!/^https?:\/\/\S+$/.test(p.baseURL ?? '')) throw new Error(`address of ${p.id}: http(s)://… expected`)
      if (p.api !== undefined && !PROTOCOLS.includes(p.api)) throw new Error(`protocol of ${p.id}: ${PROTOCOLS.join(', ')}`)
      if (p.apiKeyEnv && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(p.apiKeyEnv)) throw new Error('give the NAME of an environment variable, not the key')
    } else text(p.configDir, `account folder of ${p.id}`)
    providers.set(p.id, p)
  }
  const models = new Map()
  for (const m of config.models ?? []) {
    unique(m.id, models)
    if (!providers.has(m.provider)) throw new Error(`unknown provider for ${m.id}: ${m.provider}`)
    text(m.model, `model of ${m.id}`)
    if (m.cost !== undefined && !COSTS.includes(m.cost)) throw new Error(`usage level of ${m.id}: ${COSTS.join(', ')}`)
    if (m.contextWindow && !(Number(m.contextWindow) >= 8192)) throw new Error('context size: 8192 tokens at least')
    models.set(m.id, m)
  }
  if (o.agent && !models.has(o.agent)) throw new Error('choose the orchestrator among the declared models')
  return config
}

/** The login folders of the Claude accesses of a configuration: the accesses are closed, but a copy an interrupted call left is still taken back to them. */
export const claudeLogins = config => (config.providers ?? []).filter(p => p.type === 'claude' && p.configDir).map(p => ({ backend: 'claude', loginDir: expand(p.configDir) }))

const isLocal = url => { try { const h = new URL(url).hostname; return h === 'localhost' || /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h) } catch { return false } }
const everyday = dir => { try { const real = realpathSync(dir); return [join(homedir(), '.codex'), join(homedir(), '.claude')].some(d => { try { return realpathSync(d) === real } catch { return false } }) } catch { return false } }

/**
 * The accesses of the single core, from the configuration. What cannot be offered safely is listed with its reason and left
 * out: a login the person uses every day, a protocol the core does not speak yet.
 * @param {any} config
 * @returns {{accesses: any[], skipped: {id: string, why: string}[]}}
 */
export function accessesOf(config) {
  const accesses = []
  const skipped = []
  const effort = config.orchestrator?.effort
  for (const m of config.models ?? []) {
    const p = (config.providers ?? []).find(x => x.id === m.provider)
    if (!p) continue
    if (m.disabled || m.worker === false) { skipped.push({ id: m.id, why: m.disabled ? 'disabled' : 'turned off' }); continue }
    const common = { id: m.id, model: m.model, ...(m.contextWindow ? { contextWindow: Number(m.contextWindow) } : {}), ...(m.parallel ? { maxParallel: Number(m.parallel) } : {}) }
    if (p.type === 'openai') {
      accesses.push({ ...common, backend: 'openai', baseURL: p.baseURL, ...(p.api && p.api !== 'openai-completions' ? { api: p.api } : {}), ...(p.api === 'openai-responses' && p.reasoning === 'yes' && ['low', 'medium', 'high'].includes(effort) ? { effort } : {}), ...(p.apiKeyEnv ? { apiKeyEnv: p.apiKeyEnv } : {}), kind: m.cost === 'free' ? 'local' : 'private', dataLeaves: !isLocal(p.baseURL), modalities: ['managed'] })
      continue
    }
    if (p.type === 'claude') { skipped.push({ id: m.id, why: CLAUDE_SUBSCRIPTION_CLOSED }); continue }
    const dir = expand(p.configDir)
    if (everyday(dir) && p.allowEveryday !== true) { skipped.push({ id: m.id, why: `${p.configDir} is the login you use every day: allow it explicitly for this provider, or sign in with a login of MYRMIND's own` }); continue }
    accesses.push({ ...common, backend: p.type, loginDir: dir, ...(['low', 'medium', 'high'].includes(effort) || p.type === 'codex' ? { effort: effort ?? 'low' } : {}), ...(p.allowEveryday === true ? { allowEveryday: true } : {}), modalities: p.type === 'codex' && !CODEX_TOOLS_OFFERED ? ['managed'] : modalitiesOf(config.permissions) })
  }
  return { accesses, skipped }
}

/** @returns {any | null} the user's configuration, or null when there is none yet */
export function load() {
  if (!existsSync(configFile())) return null
  const found = JSON.parse(readFileSync(configFile(), 'utf8'))
  if (Number(found.version) > VERSION) throw new Error(`configuration: written by a newer MYRMIND (version ${found.version}); update MYRMIND: nothing was changed`)
  return validate(found)
}

/** Saves the configuration; a key typed in a provider goes to the key store, never into the file. */
export function save(config, env = process.env) {
  const next = JSON.parse(JSON.stringify(config))
  delete next.agents
  storeTyped(next.providers ?? [], env)
  validate(next)
  const file = configFile()
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  const tmp = `${file}.${process.pid}.tmp`
  writeFileSync(tmp, `${JSON.stringify({ ...next, version: VERSION }, null, 2)}\n`, { mode: 0o600 })
  renameSync(tmp, file)
  return load()
}

/**
 * The configuration of the original extension, as a configuration of this one. The old file is read only. A login used every
 * day stays in the configuration but is not offered as an access until the person allows it.
 * @param {string} file @returns {{config: any, notes: string[]}}
 */
export function fromLegacy(file) {
  const old = JSON.parse(readFileSync(file, 'utf8'))
  const notes = []
  const config = { version: VERSION, orchestrator: old.orchestrator ?? {}, permissions: old.permissions ?? (old.claudeCommands ? 'auto' : 'project'), providers: old.providers ?? [], models: old.models ?? [], migratedFrom: file }
  if (old.permissions === undefined) notes.push(`permissions: none was set, so '${config.permissions}' (the original default)`)
  for (const p of config.providers) if (p.type !== 'openai' && everyday(expand(p.configDir))) notes.push(`provider ${p.id}: ${p.configDir} is your everyday login; it is kept in the configuration and not offered until you allow it`)
  return { config, notes }
}

/** Creates the user's configuration from the first original file found; never overwrites one; reads, never writes the old one. */
export function migrate(sources) {
  if (existsSync(configFile())) return { migrated: false, why: 'a configuration already exists', notes: [] }
  for (const file of sources) {
    if (!existsSync(file)) continue
    const { config, notes } = fromLegacy(file)
    save(config)
    return { migrated: true, from: file, notes }
  }
  return { migrated: false, why: 'no configuration of the original extension found', notes: [] }
}
