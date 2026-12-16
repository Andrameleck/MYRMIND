// The first mission: one agent, one small repair in a throwaway repository, checked by tests it can not change.
import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createEngine, replay } from '../../core/engine.mjs'
import { createRuntime } from '../../core/runtime.mjs'
import { report, observed } from '../../core/measures.mjs'
import { dump } from '../../core/db.mjs'
import { POLICIES } from '../../sim/policies.mjs'
import { createCodexAdapter } from './adapter.mjs'
import { MODEL, EFFORT } from './client.mjs'

export const CAPS = { tokens: 60000, maxModelCalls: 3, maxActivations: 8, maxConcurrent: 1, durationMs: 600000 }
export const ESTIMATE = 15000
const TEST = ['/usr/bin/Rscript', '--vanilla', 'tests/test_water_balance.R']

// One fixed configuration, through the same registry and router as any other.
export const registry = {
  models: [{ id: MODEL, capabilities: ['code'], contextWindow: 500000, efforts: [EFFORT] }],
  accesses: [{ id: 'subscription-1', model: MODEL, provider: 'openai', adapter: 'codex-confined', kind: 'subscription', maxParallel: 1,
    operational: { tools: false, resume: false, structured: true, cancel: true, telemetry: true }, efforts: [EFFORT], security: { dataLeaves: true } }],
}

export function workspace() {
  const dir = mkdtempSync(join(tmpdir(), 'myrmind-exp-'))
  cpSync(fileURLToPath(new URL('./task', import.meta.url)), dir, { recursive: true })
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { stdio: 'pipe', encoding: 'utf8' })
  git('init', '-q')
  git('add', '-A')
  git('-c', 'user.name=experiment', '-c', 'user.email=experiment@localhost', 'commit', '-q', '-m', 'Planted error')
  return { dir, git }
}

export async function mission({ socket, fake, out, mayCall }) {
  mkdirSync(out, { recursive: true })
  const record = (name, value) => writeFileSync(join(out, name), value)
  const { dir, git } = workspace()
  const engine = createEngine({ path: join(out, 'journal.sqlite') })
  const name = 'water-balance'
  const must = (type, author, payload) => {
    const r = engine.execute({ key: `${name}:${type}:${engine.lastSeq()}`, type, mission: name, author, payload })
    if (!r.ok) throw new Error(`${type}: ${r.why}`)
  }
  must('mission.create', 'user', { mode: 'agent', objective: 'Correct water_balance() so that its tests pass, without changing the tests.',
    criteria: [{ id: 'tests' }], budget: { tokens: CAPS.tokens, maxActivations: CAPS.maxActivations, maxModelCalls: CAPS.maxModelCalls, maxConcurrent: CAPS.maxConcurrent },
    params: { registry, routing: { policy: 'fixed', fixed: `subscription-1.${EFFORT}` }, weights: { input: 1, cacheRead: 1, cacheWrite: 1, output: 1 }, workspace: true, sessions: 'stateless' } })
  // Something to consult: a convention of the project, given by the user.
  must('claim.assert', 'user', { claim: 'units', kind: 'fact', scope: 'project', text: 'water_balance: every quantity is in millimetres, and a storage is never negative' })
  must('evidence.attach', 'user', { claim: 'units', type: 'user', ref: 'project convention', revision: 1 })
  must('task.propose', 'engine', { task: 'fix', title: 'Correct the water balance so that the tests pass', criteria: ['tests'], writeSet: ['R/water_balance.R'],
    maxAttempts: 2, requirements: { verifiability: 'test', capabilities: ['code'] } })

  const adapter = createCodexAdapter({ workspace: dir, socket, fake, test: TEST, mayCall, record })
  const solo = POLICIES.agent({ model: 'unused', estimate: ESTIMATE })
  // After a failure of the infrastructure nothing more is asked of the model.
  const policy = { ...solo, propose: view => {
    const plan = solo.propose(view)
    return adapter.state.halted ? { ...plan, activations: (plan.activations ?? []).filter(a => a.kind) } : plan
  } }
  const runtime = createRuntime({ engine, adapter, mission: name, policy, capabilities: adapter.capabilities(), deadlineMs: 360000 })
  let late = false
  const timer = setTimeout(() => { late = true; adapter.state.halted = 'duration of the experiment reached'; for (const a of engine.view(name).inFlight()) adapter.cancel(a.id) }, CAPS.durationMs - 30000)
  const result = await runtime.drive()
  clearTimeout(timer)
  const events = engine.events()
  const claims = engine.db.prepare('SELECT id, scope, kind, status FROM claims').all()
  const summary = { status: result.status, claims, halted: adapter.state.halted, late, refusals: result.refusals ?? [], measures: report(events), observed: observed(events),
    replayIdentical: JSON.stringify(dump(replay(events))) === JSON.stringify(dump(engine.db)), workspace: dir, diff: git('diff'), untracked: git('status', '--porcelain') }
  record('journal.json', JSON.stringify(events, null, 1))
  record('summary.json', JSON.stringify(summary, null, 2))
  engine.close()
  return { ...summary, events }
}
