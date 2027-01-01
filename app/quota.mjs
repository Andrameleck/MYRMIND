// Plan limits of the subscription accounts, asked to the official clients: no model call, no token read, no value of a login.
// What comes back is a list of windows (label, percent used, reset time), or the reason there is none.
import { CLAUDE_SUBSCRIPTION_CLOSED } from '../adapters/claude-access.mjs'
import { execFile, spawn } from 'node:child_process'
import { accessSync, constants, existsSync, statSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'

const CLIENTS = {
  codex: { name: 'Codex', command: 'codex', install: 'npm install -g @openai/codex' },
}
const runnable = file => { try { accessSync(file, constants.X_OK); return statSync(file).isFile() } catch { return false } }
/** The client on the PATH of this process; null when absent. */
export const findClient = type => { const c = CLIENTS[type]; return c ? (process.env.PATH ?? '').split(delimiter).filter(Boolean).map(d => join(d, c.command)).find(runnable) ?? null : null }
export const clientStatus = () => Object.fromEntries(Object.entries(CLIENTS).map(([type, c]) => [type, { name: c.name, install: c.install, found: !!findClient(type) }]))
const expand = p => String(p).replace(/^~(?=[\\/]|$)/, homedir())

/** One request to the app server of the Codex client: { result } or { error }. */
export function codexCall(file, dir, method, params = {}) {
  return new Promise(resolve => {
    const child = spawn(file, ['app-server', '--listen', 'stdio://'], { env: { ...process.env, CODEX_HOME: dir }, cwd: tmpdir() })
    const done = value => { clearTimeout(timer); child.kill(); resolve(value) }
    const timer = setTimeout(() => done({ error: 'no response' }), 30000)
    const send = m => child.stdin.write(`${JSON.stringify(m)}\n`)
    let buffer = ''
    child.on('error', e => done({ error: e.message }))
    child.on('exit', () => done({ error: 'the client stopped' }))
    child.stdin.on('error', () => {})
    child.stdout.setEncoding('utf8').on('data', data => {
      const lines = (buffer + data).split('\n'); buffer = lines.pop() ?? ''
      for (const line of lines) {
        let m; try { m = JSON.parse(line) } catch { continue }
        if (m.id === 1) { send({ method: 'initialized' }); send({ id: 2, method, params }) }
        if (m.id === 2) done(m.error ? { error: String(m.error.message).slice(0, 160) } : { result: m.result })
      }
    })
    send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'myrmind', title: 'myrmind', version: '1' } } })
  })
}

async function codex(file, dir) {
  const { result, error } = await codexCall(file, dir, 'account/rateLimits/read')
  if (error) return { error, signedOut: /log ?in|sign ?in|unauthori[sz]ed|not authenticated|authentication required/i.test(error) }
  const limits = result?.rateLimits ?? {}
  const windows = [limits.primary, limits.secondary].filter(Boolean).map(w => ({
    label: w.windowDurationMins >= 1440 ? 'week' : `${Math.round(w.windowDurationMins / 60)} h`, used: w.usedPercent,
    resets: w.resetsAt ? new Date(w.resetsAt * 1000).toISOString() : '' }))
  return { windows, plan: limits.planType }
}

/**
 * The quota of each provider of the configuration. An API provider has none to read; a subscription one is asked to its client
 * with its own login folder. A login folder that does not exist is reported, never created.
 * @param {{id: string, type: string, configDir?: string, baseURL?: string}[]} providers
 */
export async function quotas(providers) {
  return Promise.all(providers.map(async p => {
    if (p.type === 'openai') return { id: p.id, api: true, local: p.baseURL }
    if (p.type === 'claude') return { id: p.id, closed: true, error: CLAUDE_SUBSCRIPTION_CLOSED }   // its client is not even started
    const file = findClient(p.type)
    if (!file) return { id: p.id, error: `${CLIENTS[p.type]?.name ?? p.type} client not installed: ${CLIENTS[p.type]?.install ?? ''}` }
    const dir = expand(p.configDir ?? '')
    if (!existsSync(dir)) return { id: p.id, error: 'not signed in', signedOut: true }
    return { id: p.id, ...(await codex(file, dir)) }
  }))
}
