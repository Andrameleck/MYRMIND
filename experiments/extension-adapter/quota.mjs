// Reads the subscription quota of the login MYRMIND keeps for itself: the client's own rate-limit report, no model call.
//   node experiments/extension-adapter/quota.mjs [label]      prints the windows (used percent, reset) and appends to the trial's raw log
import { spawn } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

const LOGIN = join(homedir(), '.local', 'share', 'myrmind', 'codex-home')
const label = process.argv[2] ?? 'reading'
const answer = await new Promise(resolve => {
  const child = spawn('codex', ['app-server', '--listen', 'stdio://'], { env: { ...process.env, CODEX_HOME: LOGIN }, cwd: tmpdir() })
  const done = v => { clearTimeout(timer); child.kill(); resolve(v) }
  const timer = setTimeout(() => done({ error: 'no answer in 30 s' }), 30000)
  const send = m => child.stdin.write(`${JSON.stringify(m)}\n`)
  let buffer = ''
  child.on('error', e => done({ error: e.message }))
  child.stdin.on('error', () => {})
  child.stdout.setEncoding('utf8').on('data', d => {
    const lines = (buffer + d).split('\n'); buffer = lines.pop()
    for (const line of lines) {
      let m; try { m = JSON.parse(line) } catch { continue }
      if (m.id === 1) { send({ method: 'initialized' }); send({ id: 2, method: 'account/rateLimits/read', params: {} }) }
      if (m.id === 2) done(m.error ? { error: String(m.error.message).slice(0, 160) } : { result: m.result })
    }
  })
  send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'myrmind-trial', title: 'myrmind-trial', version: '0.1.0' } } })
})
// Only the windows: percentages and resets, never an identifier.
const pick = w => w && typeof w === 'object' ? { usedPercent: w.usedPercent ?? w.used_percent, windowMinutes: w.windowDurationMins ?? w.window_minutes, resetsAt: w.resetsAt ?? w.resets_at } : null
const limits = answer.result?.rateLimits ?? answer.result
const out = answer.error ? { error: answer.error } : { primary: pick(limits?.primary), secondary: pick(limits?.secondary), plan: limits?.planType ?? null }
const line = { at: new Date().toISOString(), label, ...out }
console.log(JSON.stringify(line))
try { appendFileSync(join(tmpdir(), 'myrmind-vscode-trial-quota.jsonl'), `${JSON.stringify(line)}\n`) } catch {}
