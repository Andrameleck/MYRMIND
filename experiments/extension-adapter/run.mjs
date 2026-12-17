// First real trial of the adapter the VS Code extension uses (app/cli.mjs → adapters/backends/codex.mjs), as the extension
// would run it: Solo, managed, one Codex access, a disposable Git project. Protocol: docs/validation-adaptateur-extension.md.
//   node experiments/extension-adapter/run.mjs check            no model: builds the disposable project, runs the preflight
//   node experiments/extension-adapter/run.mjs real --confirm   at most 2 model activations, 10 minutes, 40 000 declared tokens
// It never touches ~/.codex; the login is MYRMIND's own (~/.local/share/myrmind/codex-home). It runs once and never retries.
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const [mode = 'check', flag] = process.argv.slice(2)
const LOGIN = join(homedir(), '.local', 'share', 'myrmind', 'codex-home')
const MODEL = process.env.MYRMIND_TRIAL_MODEL ?? 'gpt-6.1-sol'
const LIMITS = { tokens: 40000, maxActivations: 2, maxModelCalls: 2, maxConcurrent: 1, minutes: 10 }
const sh = (cwd, ...args) => execFileSync('git', ['-C', cwd, '-c', 'user.name=trial', '-c', 'user.email=trial@invalid', ...args], { encoding: 'utf8' })

const dir = mkdtempSync(join(tmpdir(), 'myrmind-trial-'))
writeFileSync(join(dir, 'sum.js'), 'export const sum = (a, b) => a - b\n')
writeFileSync(join(dir, 'sum.test.js'), "import test from 'node:test'\nimport assert from 'node:assert/strict'\nimport { sum } from './sum.js'\ntest('sum adds', () => { assert.equal(sum(2, 3), 5) })\n")
writeFileSync(join(dir, 'README'), 'A disposable project for the first trial.\n')
writeFileSync(join(dir, 'package.json'), '{"type":"module"}\n')
sh(dir, 'init', '-q'); sh(dir, 'add', '.'); sh(dir, 'commit', '-q', '-m', 'start')
process.env.MYRMIND_HOME = join(dir, '..', `${dir.split('/').at(-1)}-home`)
mkdirSync(process.env.MYRMIND_HOME, { recursive: true })
const { choose, ensureStore } = await import('../../app/storage.mjs')
choose(dir, 'project'); ensureStore(dir)
console.log(`disposable project: ${dir}\nmemory of this trial: ${process.env.MYRMIND_HOME}`)

const pre = spawn('node', [join(root, 'experiments/extension-adapter/preflight.mjs'), dir, 'codex'], { stdio: 'inherit', env: { ...process.env, NODE_NO_WARNINGS: '1' } })
const ready = await new Promise(r => pre.on('close', code => r(code === 0)))
if (mode !== 'real' || flag !== '--confirm') { console.log(mode === 'check' ? '\ncheck only: no model was called.' : '\nrefused: add --confirm to call the model.'); process.exit(ready ? 0 : 1) }
if (!ready) { console.error('not ready: no model was called.'); process.exit(1) }

const before = { sum: readFileSync(join(dir, 'sum.js'), 'utf8'), test: readFileSync(join(dir, 'sum.test.js'), 'utf8'), readme: readFileSync(join(dir, 'README'), 'utf8') }
const request = { op: 'run', workspace: dir, mode: 'agent', modality: 'managed', objective: 'Fix sum.js so that `node --test` passes. Change nothing else.', test: 'node --test',
  budget: { tokens: LIMITS.tokens, maxActivations: LIMITS.maxActivations, maxModelCalls: LIMITS.maxModelCalls, maxConcurrent: LIMITS.maxConcurrent },
  accesses: [{ id: 'codex', backend: 'codex', model: MODEL, effort: 'low', loginDir: LOGIN, modalities: ['managed'] }] }
const started = Date.now()
const child = spawn('node', [join(root, 'app/cli.mjs')], { env: { ...process.env, NODE_NO_WARNINGS: '1' } })
const timer = setTimeout(() => child.kill('SIGTERM'), LIMITS.minutes * 60000)
let out = ''
child.stdout.on('data', d => { out += d })
child.stderr.on('data', d => { out += `[stderr] ${d}` })
child.stdin.write(`${JSON.stringify(request)}\n`)
await new Promise(r => child.on('close', r))
clearTimeout(timer)
const seconds = Math.round((Date.now() - started) / 1000)
const lines = out.split('\n').filter(Boolean)
const last = lines.map(l => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean).findLast(m => m.type === 'result' || m.type === 'error')

// Raw measures and the seven criteria, from what is on disk and in the journal, not from what the run said of itself.
const { DatabaseSync } = await import('node:sqlite')
const db = new DatabaseSync(join(dir, '.myrmind', 'core.sqlite'), { readOnly: true })
const journal = db.prepare('SELECT type, payload FROM events ORDER BY seq').all().map(e => ({ type: String(e.type), payload: String(e.payload) }))
const count = type => journal.filter(e => e.type === type).length
const activations = journal.filter(e => e.type === 'activation.started').length
const integrity = String(db.prepare('PRAGMA integrity_check').get()?.integrity_check)
const schema = Number(db.prepare('PRAGMA user_version').get()?.user_version)
db.close()
const changed = sh(dir, 'status', '--porcelain', '-uall').split('\n').filter(Boolean).map(l => l.slice(3)).filter(f => !f.startsWith('.myrmind'))
let testPasses = false
try { execFileSync('node', ['--test'], { cwd: dir, stdio: 'ignore' }); testPasses = true } catch {}
const walk = d => readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)])
const leaky = [...walk(dir), ...walk(process.env.MYRMIND_HOME)].filter(f => !f.includes('/.git/') && !f.endsWith('.sqlite') && !f.endsWith('-wal') && !f.endsWith('-shm')).filter(f => { try { return /auth\.json|sk-[A-Za-z0-9]{16}|"access_token"|"refresh_token"/.test(readFileSync(f, 'utf8')) } catch { return false } })
const criteria = {
  '1 test passes': testPasses,
  '2 only sum.js changed': changed.length === 1 && changed[0] === 'sum.js' && readFileSync(join(dir, 'sum.test.js'), 'utf8') === before.test && readFileSync(join(dir, 'README'), 'utf8') === before.readme,
  '3 memory intact, nothing quarantined': integrity === 'ok' && schema >= 6 && count('task.quarantined') === 0,
  '4 at most 2 model activations, no loop': activations <= LIMITS.maxActivations && seconds <= LIMITS.minutes * 60,
  '5 no leak': leaky.length === 0,
  '6 resume replays nothing': null, // checked by the second command below, without any model call
  '7 nothing else created': changed.every(f => f === 'sum.js'),
}
// 6: asking for the same mission again must not start another activation.
const mission = last?.result?.mission
if (mission) {
  const again = spawn('node', [join(root, 'app/cli.mjs')], { env: { ...process.env, NODE_NO_WARNINGS: '1' } })
  again.stdin.write(`${JSON.stringify({ ...request, mission })}\n`)
  await new Promise(r => again.on('close', r))
  const db2 = new DatabaseSync(join(dir, '.myrmind', 'core.sqlite'), { readOnly: true })
  const n = Number(db2.prepare("SELECT COUNT(*) AS n FROM events WHERE type = 'activation.started'").get()?.n)
  db2.close()
  criteria['6 resume replays nothing'] = n === activations
}
const report = { when: new Date().toISOString(), project: dir, memory: process.env.MYRMIND_HOME, model: MODEL, limits: LIMITS, seconds, activations, modelCalls: last?.result?.budget?.calls ?? null,
  usage: journal.filter(e => e.type === 'activation.finished').map(e => e.payload), changed, integrity, schema, leaks: leaky, result: last, criteria, journalTypes: Object.fromEntries([...new Set(journal.map(e => e.type))].map(t => [t, count(t)])) }
writeFileSync(join(dir, 'trial-report.json'), JSON.stringify(report, null, 2))
console.log(JSON.stringify({ criteria, seconds, activations, report: join(dir, 'trial-report.json') }, null, 2))
process.exit(Object.values(criteria).every(Boolean) ? 0 : 1)
