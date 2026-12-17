// The same trial as run.mjs, driven by a person from the VS Code panel. This script only prepares the disposable project and
// reads back what the run left on disk: it never calls a model.
//   node experiments/extension-adapter/vscode-trial.mjs prepare [dir]     disposable Git project (nothing else is created)
//   node experiments/extension-adapter/vscode-trial.mjs collect <dir>     raw measures, the seven criteria, journal facts
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const [mode, arg] = process.argv.slice(2)
const git = (dir, ...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=trial', '-c', 'user.email=trial@invalid', ...a], { encoding: 'utf8' })

if (mode === 'prepare') {
  const dir = resolve(arg ?? '/tmp/myrmind-vscode-trial')
  if (existsSync(dir)) { console.error(`${dir} exists: choose another folder`); process.exit(1) }
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'sum.js'), 'export const sum = (a, b) => a - b\n')
  writeFileSync(join(dir, 'sum.test.js'), "import test from 'node:test'\nimport assert from 'node:assert/strict'\nimport { sum } from './sum.js'\ntest('sum adds', () => { assert.equal(sum(2, 3), 5) })\n")
  writeFileSync(join(dir, 'README'), 'A disposable project for the VS Code trial.\n')
  writeFileSync(join(dir, 'package.json'), '{"type":"module"}\n')
  git(dir, 'init', '-q'); git(dir, 'add', '.'); git(dir, 'commit', '-q', '-m', 'start')
  console.log(dir)
} else if (mode === 'collect') {
  const dir = resolve(arg ?? '')
  const file = join(dir, '.myrmind', 'core.sqlite')
  if (!existsSync(file)) { console.error('no .myrmind/core.sqlite in the project: the memory was kept outside or nothing ran'); process.exit(1) }
  const db = new DatabaseSync(file, { readOnly: true })
  const rows = sql => db.prepare(sql).all().map(r => ({ ...r }))
  const events = rows('SELECT seq, type, payload FROM events ORDER BY seq').map(e => ({ seq: e.seq, type: String(e.type), payload: JSON.parse(String(e.payload)) }))
  const finished = events.filter(e => e.type === 'activation.finished')
  const started = events.filter(e => e.type === 'activation.started')
  const budget = rows("SELECT json_extract(payload,'$.budget') AS b FROM events WHERE type='mission.created'")[0]
  const model = finished.filter(e => e.payload.usage?.input !== undefined)
  const sums = key => model.reduce((n, e) => n + (e.payload.usage?.[key] ?? 0), 0)
  const charged = finished.reduce((n, e) => n + Number(e.payload.charged ?? 0), 0)
  const status = git(dir, 'status', '--porcelain', '-uall').split('\n').filter(Boolean).map(l => l.slice(3)).filter(f => !f.startsWith('.myrmind') && f !== 'trial-report.json')
  let test = false
  try { execFileSync('node', ['--test'], { cwd: dir, stdio: 'ignore' }); test = true } catch {}
  const integrity = String(db.prepare('PRAGMA integrity_check').get()?.integrity_check)
  const schema = Number(db.prepare('PRAGMA user_version').get()?.user_version)
  const claims = rows('SELECT id, kind, status, scope FROM claims')
  const evidence = rows('SELECT claim, type, author, strength, judged FROM evidence')
  db.close()
  const walk = d => readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? (e.name === '.git' ? [] : walk(join(d, e.name))) : [join(d, e.name)])
  const leaks = walk(dir).filter(f => !/\.sqlite(-wal|-shm)?$/.test(f)).filter(f => { try { return /auth\.json|sk-[A-Za-z0-9]{16}|"access_token"|"refresh_token"/.test(readFileSync(f, 'utf8')) } catch { return false } })
  const report = {
    project: dir, activations: started.length, modelCalls: model.length, journalTypes: Object.fromEntries([...new Set(events.map(e => e.type))].map(t => [t, events.filter(x => x.type === t).length])),
    usage: model.map(e => ({ activation: e.payload.activation, ...e.payload.usage, charged: e.payload.charged })),
    totals: { input: sums('input'), output: sums('output'), cacheRead: sums('cacheRead'), reasoning: sums('reasoning'), charged,
      weighting: 'charged = input + 0.1*cacheRead + cacheWrite + 5*output (core/resources.mjs WEIGHTS)', checkCharged: sums('input') + 0.1 * sums('cacheRead') + sums('cacheWrite') + 5 * sums('output') },
    changed: status, claims, evidence, integrity, schema, leaks,
    criteria: { '1 test passes': test, '2 only sum.js changed': status.length === 1 && status[0] === 'sum.js', '3 memory intact': integrity === 'ok' && schema >= 6 && !events.some(e => e.type === 'task.quarantined'),
      '4 at most one model call': model.length <= 1, '5 no leak': leaks.length === 0, '7 nothing else created': status.every(f => f === 'sum.js') }, budgetDeclared: budget?.b ? JSON.parse(String(budget.b)) : null,
  }
  writeFileSync(join(dir, 'trial-report.json'), JSON.stringify(report, null, 2))
  console.log(JSON.stringify(report, null, 2))
} else { console.error('usage: vscode-trial.mjs prepare [dir] | collect <dir>'); process.exit(2) }
