// Plan limits per account, asked to the official CLIs (no model call, no token read).
const { spawn, execFile } = require('child_process')
const os = require('os')
const { expand } = require('./config')
const clients = require('./clients')

function claude(dir) {
  const client = clients.command('claude')
  return new Promise(resolve => {
    const child = execFile(client.file, [...client.args, '-p', '/usage', '--output-format', 'json', '--safe-mode', '--no-session-persistence'],
      { env: { ...process.env, CLAUDE_CONFIG_DIR: dir }, timeout: 60000, cwd: os.tmpdir() }, (error, out) => {
        try {
          const parsed = JSON.parse(out)
          const text = (Array.isArray(parsed) ? parsed.findLast(e => e.type === 'result') : parsed).result
          // Newer clients put more between "used" and "resets" (time elapsed in the window).
          const windows = [...text.matchAll(/^Current (.+?): (\d+)% used(?: · (?!resets )[^·\n]+)*(?: · resets (.+))?$/gm)]
            .map(m => ({ label: m[1] === 'session' ? '5 h' : m[1] === 'week (all models)' ? 'week' : m[1], used: Number(m[2]), resets: m[3] || '' }))
          if (windows.length) return resolve({ windows })
        } catch {}
        // No figure to read: it happens just after a reset. Only the account itself says whether it is signed in.
        execFile(client.file, [...client.args, 'auth', 'status'], { env: { ...process.env, CLAUDE_CONFIG_DIR: dir }, timeout: 30000, cwd: os.tmpdir() }, (failed, status) => {
          let loggedIn
          try { loggedIn = JSON.parse(status).loggedIn } catch {}
          resolve(loggedIn === false ? { error: 'not signed in', signedOut: true }
            : loggedIn === true ? { windows: [] } : { error: error ? 'the client failed' : 'unreadable answer' })
        })
      })
    child.stdin.end()
  })
}

// One request to the Codex app server: resolves to { result } or { error }.
function codexCall(dir, method, params = {}) {
  const client = clients.command('codex')
  return new Promise(resolve => {
    const child = spawn(client.file, [...client.args, 'app-server', '--stdio'], { env: { ...process.env, CODEX_HOME: dir }, cwd: os.tmpdir() })
    const done = value => { clearTimeout(timer); child.kill(); resolve(value) }
    const timer = setTimeout(() => done({ error: 'no response' }), 30000)
    const send = m => child.stdin.write(`${JSON.stringify(m)}\n`)
    let buffer = ''
    child.on('error', e => done({ error: e.message }))
    child.on('exit', () => done({ error: 'the client stopped' }))
    child.stdin.on('error', () => {})
    child.stdout.setEncoding('utf8').on('data', data => {
      const lines = (buffer + data).split('\n')
      buffer = lines.pop()
      for (const line of lines) {
        let m
        try { m = JSON.parse(line) } catch { continue }
        if (m.id === 1) { send({ method: 'initialized' }); send({ id: 2, method, params }) }
        if (m.id !== 2) continue
        done(m.error ? { error: String(m.error.message).slice(0, 160) } : { result: m.result })
      }
    })
    send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'harness-ui', title: 'harness-ui', version: '0.1.0' } } })
  })
}

async function codex(dir) {
  const { result, error } = await codexCall(dir, 'account/rateLimits/read')
  if (error) return { error, signedOut: /log ?in|sign ?in|unauthori[sz]ed|not authenticated|authentication required/i.test(error) }
  const limits = result.rateLimits
  const windows = [limits.primary, limits.secondary].filter(Boolean).map(w => ({
    label: w.windowDurationMins >= 1440 ? 'week' : `${Math.round(w.windowDurationMins / 60)} h`,
    used: w.usedPercent,
    resets: w.resetsAt ? new Date(w.resetsAt * 1000).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' }) : '',
  }))
  return { windows, plan: limits.planType }
}

async function quotas(providers) {
  return Promise.all(providers.map(async a => {
    if (a.type === 'openai') return { id: a.id, api: true, local: a.baseURL }
    if (!clients.find(a.type)) return { id: a.id, error: clients.missing(a.type) }
    const dir = expand(a.configDir)
    return { id: a.id, ...(await (a.type === 'claude' ? claude(dir) : codex(dir))) }
  }))
}

module.exports = { quotas, codexCall }
