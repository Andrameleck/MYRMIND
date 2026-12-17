// API keys, kept apart from every project and from every shareable file: ~/.config/curia/keys.env, NAME=value lines, readable
// by their owner only. The configuration holds only the NAME of a variable. Nothing here returns a value to an interface:
// a person sees names and whether each is set.
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

/** The user's own configuration folder (MYRMIND_CONFIG_HOME for tests and portable installs). */
export const userDir = () => process.env.MYRMIND_CONFIG_HOME ?? join(homedir(), '.config', 'curia')
export const keysFile = () => {
  const own = join(userDir(), 'keys.env')
  const old = join(homedir(), '.config', 'agent-harness', 'keys.env')
  return !process.env.MYRMIND_CONFIG_HOME && !existsSync(own) && existsSync(old) ? old : own
}
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/
const LINE = /^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=\s*(.*?)\s*$/

const read = () => { try { return readFileSync(keysFile(), 'utf8').split('\n') } catch { return [] } }
const parsed = () => read().flatMap(line => { const m = LINE.exec(line); const v = m?.[2].replace(/^(["'])(.*)\1$/, '$2'); return m && v ? [[m[1], v]] : [] })

/** Puts the stored keys in the environment of this process (never over a variable already set). */
export function loadKeys(env = process.env) {
  for (const [name, value] of parsed()) if (env[name] === undefined || env[name] === '') env[name] = value
}

/** The names of the keys and whether each is set: never a value, not even a part of one. */
export const listKeys = () => parsed().map(([name]) => ({ name, set: true }))

export function saveKey(name, value, env = process.env) {
  const key = String(value ?? '').trim()
  if (!NAME.test(String(name))) throw new Error(`invalid variable name: ${name}`)
  if (!key || /\s/.test(key)) throw new Error('an API key has no spaces or line breaks: paste only the key')
  const mine = new RegExp(`^\\s*(?:export\\s+)?${name}\\s*=`)
  const lines = read().filter(l => !mine.test(l))
  while (lines.at(-1) === '') lines.pop()
  const file = keysFile()
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  writeFileSync(file, `${[...lines, `${name}=${key}`].join('\n')}\n`, { mode: 0o600 })
  chmodSync(file, 0o600)
  env[name] = key
}

export function deleteKey(name, env = process.env) {
  if (!NAME.test(String(name))) throw new Error(`invalid variable name: ${name}`)
  const mine = new RegExp(`^\\s*(?:export\\s+)?${name}\\s*=`)
  const lines = read().filter(l => !mine.test(l))
  while (lines.at(-1) === '') lines.pop()
  if (existsSync(keysFile())) { writeFileSync(keysFile(), lines.length ? `${lines.join('\n')}\n` : '', { mode: 0o600 }); chmodSync(keysFile(), 0o600) }
  delete env[name]
}

/** Moves the keys typed in a form out of the providers, before they are saved: a provider keeps the name of its variable. */
export function storeTyped(providers, env = process.env) {
  for (const p of providers) {
    const typed = p.key
    delete p.key
    if (!typed?.trim() || p.type !== 'openai') continue
    const shared = providers.some(o => o !== p && o.apiKeyEnv === p.apiKeyEnv)
    if (!p.apiKeyEnv || shared) p.apiKeyEnv = `CURIA_${String(p.id).toUpperCase().replace(/[^A-Z0-9]/g, '_')}_KEY`
    saveKey(p.apiKeyEnv, typed, env)
  }
}
