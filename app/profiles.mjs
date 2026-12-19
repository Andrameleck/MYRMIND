// Profiles of agents: the usual roles of a team (app/roles.json) and those the user defines or adjusts
// (~/.config/myrmind/profiles.json, by id). The strategies that plan (team, hive, delegation) give the sheet of roles to the
// agent that organises; a profile can only describe a post, it grants no right, no budget and no model.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { userDir } from './keys.mjs'
import { load } from './userconfig.mjs'

export const VERSION = 1
const ID = /^[a-z][a-z0-9-]{1,30}$/
const FIELDS = ['name', 'when', 'delivers', 'never', 'effort']
const MAX_FIELD = 300
const MAX_USER = 20
const SECRET = /(sk-[A-Za-z0-9_-]{16,}|-----BEGIN [A-Z ]*PRIVATE|api[_-]?key\s*[:=]|password\s*[:=])/i
export const file = () => join(userDir(), 'profiles.json')
const defaults = () => JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'roles.json'), 'utf8'))

/** @param {any} role @returns {string[]} the problems, none when valid. */
export function check(role) {
  const out = []
  if (!role || typeof role !== 'object' || Array.isArray(role)) return ['a profile is an object']
  if (!ID.test(String(role.id))) out.push(`id: lowercase letters, digits and dashes (2 to 31): ${String(role.id).slice(0, 40)}`)
  for (const k of Object.keys(role)) if (k !== 'id' && !FIELDS.includes(k)) out.push(`unknown field: ${k}`)
  for (const k of FIELDS) {
    if (role[k] === undefined) continue
    if (typeof role[k] !== 'string' || !role[k].trim()) out.push(`${k}: a text`)
    else if (role[k].length > MAX_FIELD) out.push(`${k}: at most ${MAX_FIELD} characters`)
    else if (SECRET.test(role[k])) out.push(`${k}: looks like a credential, which never goes in a profile`)
  }
  for (const k of ['name', 'when', 'delivers']) if (role[k] === undefined) out.push(`${k}: required`)
  return out
}

/** The user's profiles, those that are valid; the others are reported, never used. */
export function userProfiles() {
  let data = null
  try { data = JSON.parse(readFileSync(file(), 'utf8')) } catch { return { roles: [], skipped: [] } }
  if (data?.version > VERSION) throw new Error('profiles: written by a newer version')
  const roles = []
  const skipped = []
  for (const r of Array.isArray(data?.roles) ? data.roles.slice(0, MAX_USER) : []) {
    const problems = check(r)
    if (problems.length) skipped.push({ id: String(r?.id ?? '?').slice(0, 40), problems })
    else roles.push(r)
  }
  return { roles, skipped }
}

/** The roles in force: a role of the user replaces the usual one with the same id. */
export function roles() {
  const mine = userProfiles().roles
  return [...defaults().filter(r => !mine.some(m => m.id === r.id)), ...mine]
}

export function save(role) {
  const problems = check(role)
  if (problems.length) throw new Error(`profiles: ${problems.join('; ')}`)
  const { roles: current } = userProfiles()
  const next = [...current.filter(r => r.id !== role.id), Object.fromEntries(['id', ...FIELDS].filter(k => role[k] !== undefined).map(k => [k, role[k]]))]
  if (next.length > MAX_USER) throw new Error(`profiles: at most ${MAX_USER} of your own`)
  mkdirSync(userDir(), { recursive: true, mode: 0o700 })
  writeFileSync(`${file()}.tmp`, JSON.stringify({ version: VERSION, roles: next }, null, 2), { mode: 0o600 })
  renameSync(`${file()}.tmp`, file())
}
export function remove(id) {
  const { roles: current } = userProfiles()
  if (!current.some(r => r.id === id)) throw new Error(`profiles: none of yours is called ${id}`)
  writeFileSync(`${file()}.tmp`, JSON.stringify({ version: VERSION, roles: current.filter(r => r.id !== id) }, null, 2), { mode: 0o600 })
  renameSync(`${file()}.tmp`, file())
}

/** What the agent that organises is given. */
export function sheet() {
  const policy = String(settings().policy ?? '').trim()
  return `${policy ? `Instructions of the user for whoever organises the work (they never widen a right or a budget):\n${policy}\n\n` : ''}Usual roles (pick among them or define your own; a role describes a post, it grants no right):\n${roles().map(r => `- ${r.id}: when ${r.when}. Delivers ${r.delivers}.${r.never ? ` Never ${r.never}.` : ''}${r.effort ? ` Reasoning: ${r.effort}.` : ''}`).join('\n')}`
}

const settings = () => { try { return load()?.orchestrator ?? {} } catch { return {} } }
/** "Minimal code": the rules the user asked every agent that writes code to follow (app/lean.md, Ponytail, MIT). */
export function workRules() {
  if (settings().lean !== true) return ''
  try { return readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'lean.md'), 'utf8') } catch { return '' }
}
