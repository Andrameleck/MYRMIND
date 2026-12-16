// The deterministic core: invariants, idempotence, concurrency between processes, recovery after a crash, replay.
// No model is called. Run: node --test scripts/ci/test-core.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createEngine, replay } from '../../core/engine.mjs'
import { createRuntime } from '../../core/runtime.mjs'
import { dump } from '../../core/db.mjs'
import { ledger } from '../../core/resources.mjs'
import { levelOf } from '../../core/permissions.mjs'
import { competence } from '../../core/agents.mjs'
import { LEASE_MS } from '../../core/tasks.mjs'
import { logicalClock } from '../../core/util.mjs'
import { createScripted } from '../../adapters/scripted.mjs'
import { POLICIES } from '../../sim/policies.mjs'

const worker = fileURLToPath(new URL('./core/worker.mjs', import.meta.url))
const scratch = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'myrmind-core-')), 'db')
const child = (...args) => new Promise(resolve => {
  const p = spawn(process.execPath, [worker, ...args], { env: { ...process.env, NODE_NO_WARNINGS: '1' } })
  let out = ''
  let err = ''
  p.stdout.on('data', d => { out += d })
  p.stderr.on('data', d => { err += d })
  p.on('close', (code, signal) => resolve({ code, signal, out, err }))
})

let keys = 0
/** An engine with one mission; `do` runs a command with a fresh key. */
function setup({ mode = 'hive', budget = {}, params = {}, agents = ['a', 'b'], tasks = [{}], file } = {}) {
  const clock = logicalClock(1000)
  const engine = createEngine({ path: file, clock })
  const run = (type, author, payload, key = `k${++keys}`) => engine.execute({ key, type, mission: 'm', author, payload })
  const ok = (...args) => { const r = run(...args); assert.equal(r.ok, true, r.why); return r }
  const no = (pattern, ...args) => { const r = run(...args); assert.equal(r.ok, false, `${args[0]} was accepted`); assert.match(r.why, pattern); return r }
  ok('mission.create', 'user', { mode, objective: 'o', criteria: tasks.map((_, i) => ({ id: `c${i + 1}` })), budget: { tokens: 100000, maxActivations: 100, maxConcurrent: 4, ...budget }, params })
  const role = { agent: 'chat', subagents: 'worker', squad: 'member', hive: 'peer' }[mode]
  if (mode === 'subagents' || mode === 'squad') ok('agent.create', 'engine', { agent: 'orch', role: 'orchestrator' })
  for (const agent of agents) ok('agent.create', 'engine', { agent, role, parent: 'orch' })
  tasks.forEach((t, i) => ok('task.propose', 'engine', { task: `t${i + 1}`, criteria: [`c${i + 1}`], writeSet: [`src/${i + 1}/`], ...t }))
  const lease = (task, agent) => { ok('task.lease', 'engine', { task, agent }); return engine.view('m').task(task).lease.token }
  const start = (activation, agent, task, action = 'produce', estimate = 1000) => ok('activation.start', 'engine', { activation, agent, task, action, model: 'x', estimate })
  const finish = (activation, outcome = 'ok', usage = { input: 500, output: 100 }) => ok('activation.finish', 'engine', { activation, outcome, usage })
  /** Lease, call, deliver: the task ends in review. */
  const deliver = (task, agent, activation) => {
    const token = lease(task, agent)
    start(activation, agent, task)
    finish(activation)
    ok('task.deliver', agent, { task, token, revision: engine.view('m').task(task).revision, model: 'x', result: {} })
  }
  const verdict = (task, author, method, pass = 'pass', evidence = ['e']) =>
    ['task.verdict', author, { task, method, verdict: pass, evidence, revision: engine.view('m').task(task).revision }]
  return { engine, clock, run, ok, no, lease, start, finish, deliver, verdict, view: () => engine.view('m') }
}

test('one holder per task, fenced by a growing token', () => {
  const s = setup()
  const first = s.lease('t1', 'a')
  s.no(/not ready/, 'task.lease', 'engine', { task: 't1', agent: 'b' })
  s.clock.advance(s.clock.now() + LEASE_MS)
  s.ok('lease.sweep', 'engine', {})
  const second = s.lease('t1', 'b')
  assert.ok(second > first)
  s.start('x', 'b', 't1')
  s.no(/not held/, 'task.deliver', 'a', { task: 't1', token: first, revision: 1, model: 'x' })
  s.no(/stale token/, 'task.deliver', 'b', { task: 't1', token: first, revision: 1, model: 'x' })
  s.no(/revision/, 'task.deliver', 'b', { task: 't1', token: second, revision: 2, model: 'x' })
  s.ok('task.deliver', 'b', { task: 't1', token: second, revision: 1, model: 'x' })
})

test('write sets that cross are not held together; paths stay inside the repository', () => {
  const s = setup({ tasks: [{ writeSet: ['src/'] }, { writeSet: ['src/a.js'] }] })
  s.lease('t1', 'a')
  s.no(/overlaps/, 'task.lease', 'engine', { task: 't2', agent: 'b' })
  for (const bad of ['/etc/passwd', '../x', 'a/../../x', 'C:/x', 'a\\b', './a']) {
    s.no(/path/, 'task.propose', 'engine', { task: 'bad', writeSet: [bad] })
  }
})

test('no activation without a reservation that fits, counting calls in flight', () => {
  const s = setup({ budget: { tokens: 10000 }, tasks: [{}, {}, {}], agents: ['a', 'b', 'c'] })
  s.lease('t1', 'a')
  s.start('x1', 'a', 't1', 'produce', 6000)
  s.lease('t2', 'b')
  s.no(/budget/, 'activation.start', 'engine', { activation: 'x2', agent: 'b', task: 't2', action: 'produce', model: 'x', estimate: 6000 })
  s.no(/estimate/, 'activation.start', 'engine', { activation: 'x2', agent: 'b', task: 't2', action: 'produce', model: 'x', estimate: 0 })
  // An unknown usage is charged at its reservation, and marked.
  s.finish('x1', 'ok', null)
  const a = s.view().activation('x1')
  assert.deepEqual([a.charged, a.measured], [6000, 0])
  // The real cost may pass the limit (soft); nothing new starts after it.
  s.start('x2', 'b', 't2', 'produce', 4000)
  s.finish('x2', 'ok', { input: 9000, output: 100 })
  assert.ok(ledger(s.view()).spent > 10000)
  s.lease('t3', 'c')
  s.no(/budget/, 'activation.start', 'engine', { activation: 'x3', agent: 'c', task: 't3', action: 'produce', model: 'x', estimate: 1 })
  s.ok('budget.raise', 'user', { budget: { tokens: 100000 } })
  s.no(/only the user/, 'budget.raise', 'a', { budget: { tokens: 1e9 } })
  s.start('x3', 'c', 't3')
})

test('from 85 % only verification starts', () => {
  const s = setup({ budget: { tokens: 10000 }, tasks: [{}, {}] })
  const token = s.lease('t1', 'a')
  s.start('x1', 'a', 't1', 'produce', 1000)
  s.finish('x1', 'ok', { input: 8600, output: 0 })
  s.ok('task.deliver', 'a', { task: 't1', token, revision: 1, model: 'x' })
  s.lease('t2', 'a')
  s.no(/85/, 'activation.start', 'engine', { activation: 'x2', agent: 'a', task: 't2', action: 'produce', model: 'x', estimate: 100 })
  s.start('v', 'b', 't1', 'verify', 100)
})

test('an expired lease frees the task, not the slot; nothing runs again before reconciliation', () => {
  const s = setup({ budget: { maxConcurrent: 1 }, tasks: [{}, {}] })
  s.lease('t1', 'a')
  s.start('x', 'a', 't1')
  s.clock.advance(s.clock.now() + LEASE_MS)
  s.ok('lease.sweep', 'engine', {})
  assert.equal(s.view().task('t1').state, 'ready')
  assert.equal(s.view().activation('x').state, 'unknown')
  s.no(/has not ended/, 'task.lease', 'engine', { task: 't1', agent: 'b' })
  s.lease('t2', 'b')
  s.no(/slots/, 'activation.start', 'engine', { activation: 'y', agent: 'b', task: 't2', action: 'produce', model: 'x', estimate: 10 })
  s.finish('x', 'ended', null)
  s.start('y', 'b', 't2')
})

test('done needs a proof; who may give it depends on the mode and on the task', () => {
  const s = setup({ tasks: [{ critical: true }, { peerReview: true }, {}] })
  s.deliver('t1', 'a', 'x1')
  s.no(/needs evidence/, ...s.verdict('t1', 'b', 'independent_review', 'pass', []))
  s.no(/another agent/, ...s.verdict('t1', 'a', 'independent_review'))
  s.no(/producer/, ...s.verdict('t1', 'a', 'self'))
  s.no(/only the engine/, ...s.verdict('t1', 'b', 'test'))
  s.no(/only the user/, ...s.verdict('t1', 'b', 'user'))
  s.ok(...s.verdict('t1', 'b', 'independent_review'))
  s.deliver('t2', 'a', 'x2')
  s.no(/another agent/, ...s.verdict('t2', 'user', 'user'))
  s.no(/another agent/, ...s.verdict('t2', 'engine', 'test'))
  s.ok(...s.verdict('t2', 'b', 'independent_review'))
  assert.equal(competence(s.engine.db, { agent: 'a', model: 'x', domain: 'general' }), 4 / 6)
})

test('solo recruits no reviewer: the criterion stays unmet and the user is told', () => {
  const s = setup({ mode: 'agent', agents: ['solo'], tasks: [{ peerReview: true }, { critical: true }] })
  s.no(/single decision unit/, 'agent.create', 'engine', { agent: 'other', role: 'chat' })
  const token = s.lease('t1', 'solo')
  s.start('x1', 'solo', 't1')
  s.no(/one activation at a time/, 'activation.start', 'engine', { activation: 'x2', agent: 'solo', action: 'consolidate', model: 'x', estimate: 1 })
  s.finish('x1')
  const delivered = s.ok('task.deliver', 'solo', { task: 't1', token, revision: 1, model: 'x' })
  assert.ok(delivered.events.some(e => e.type === 'user.notified'))
  s.no(/another agent/, ...s.verdict('t1', 'solo', 'self'))
  s.deliver('t2', 'solo', 'x3')
  s.ok(...s.verdict('t2', 'solo', 'self')) // a critical task: a self-check with evidence is enough in solo
  s.no(/not met: c1/, 'mission.close', 'engine', { status: 'SUCCESS' })
})

test('delegation is a star: a sub-agent creates neither agents nor tasks, and four run at most', () => {
  const s = setup({ mode: 'subagents', agents: ['a', 'b', 'c', 'd', 'e'], budget: { maxConcurrent: 10 }, tasks: [{}, {}, {}, {}, {}] })
  s.no(/only the orchestrator/, 'agent.create', 'a', { agent: 'sub', role: 'worker', parent: 'a' })
  s.no(/only the orchestrator/, 'task.propose', 'a', { task: 'more' })
  s.no(/attached to the orchestrator/, 'agent.create', 'orch', { agent: 'f', role: 'worker', parent: 'a' })
  for (const [i, agent] of ['a', 'b', 'c', 'd'].entries()) { s.lease(`t${i + 1}`, agent); s.start(`x${agent}`, agent, `t${i + 1}`) }
  s.lease('t5', 'e')
  s.no(/four sub-agents/, 'activation.start', 'engine', { activation: 'xe', agent: 'e', task: 't5', action: 'produce', model: 'x', estimate: 1 })
  s.finish('xa')
  s.ok('task.deliver', 'a', { task: 't1', token: s.view().task('t1').lease.token, revision: 1, model: 'x' })
  s.no(/parent checks/, ...s.verdict('t1', 'b', 'independent_review'))
  s.ok(...s.verdict('t1', 'orch', 'independent_review'))
  assert.equal(s.engine.events().filter(e => e.type === 'command.rejected').length, 5)
})

test('a refusal opens a new revision, then fails; dependents wait; success needs every criterion', () => {
  const s = setup({ tasks: [{ maxAttempts: 2 }, { deps: ['t1'] }] })
  assert.equal(s.view().task('t2').state, 'blocked')
  s.no(/not ready/, 'task.lease', 'engine', { task: 't2', agent: 'a' })
  s.no(/unknown dependency/, 'task.propose', 'engine', { task: 't9', deps: ['t9'] })
  s.deliver('t1', 'a', 'x1')
  s.ok(...s.verdict('t1', 'b', 'independent_review', 'fail'))
  assert.deepEqual([s.view().task('t1').state, s.view().task('t1').revision], ['ready', 2])
  s.deliver('t1', 'a', 'x2')
  s.ok(...s.verdict('t1', 'b', 'independent_review', 'fail'))
  assert.equal(s.view().task('t1').state, 'failed')
  s.no(/not met/, 'mission.close', 'engine', { status: 'SUCCESS' })
  s.no(/only the user/, 'mission.close', 'engine', { status: 'CANCELLED' })
  s.ok('mission.close', 'engine', { status: 'FAILED' })
  s.no(/closed/, 'task.propose', 'engine', { task: 't3' })
})

test('a command played twice changes nothing; a key is not reused; bad input leaves no trace of state', () => {
  const s = setup()
  const before = s.engine.lastSeq()
  s.ok('task.lease', 'engine', { task: 't1', agent: 'a' }, 'once')
  const again = s.run('task.lease', 'engine', { task: 't1', agent: 'a' }, 'once')
  assert.deepEqual([again.ok, again.duplicate, s.engine.lastSeq()], [true, true, before + 1])
  s.no(/another command/, 'task.lease', 'engine', { task: 't1', agent: 'b' }, 'once')
  const refused = s.run('task.lease', 'engine', { task: 't1', agent: 'b' }, 'twice')
  assert.deepEqual(s.run('task.lease', 'engine', { task: 't1', agent: 'b' }, 'twice').why, refused.why)
  assert.equal(s.engine.lastSeq(), before + 2)
  s.no(/unknown command/, 'db.drop', 'engine', {})
  s.no(/reserved to the engine/, 'activation.start', 'a', {})
  s.no(/author: unknown/, 'task.propose', 'mallory', { task: 'z' })
  s.no(/invalid identifier/, 'task.propose', 'engine', { task: '../z' })
  assert.throws(() => s.run('budget.raise', 'user', { budget: { tokens: NaN } }), /finite/)
})

test('permissions: nothing is enforced that a shell can go around', () => {
  const shell = { shell: true, toolList: true, writeConfinement: 'none', readConfinement: false }
  for (const action of ['state', 'write_paths', 'write_workspace', 'read', 'spawn_agent']) assert.notEqual(levelOf(action, shell).level, 'enforced', action)
  assert.equal(levelOf('state', { ...shell, shell: false }).level, 'enforced')
  assert.equal(levelOf('state', { ...shell, writeConfinement: 'workspace' }).level, 'advisory') // .myrmind is inside
  assert.equal(levelOf('write_paths', { ...shell, writeConfinement: 'worktree' }).level, 'enforced')
  assert.equal(levelOf('spawn_agent', { ...shell, toolList: false }).level, 'unavailable')
  const s = setup({ params: { strict: true, requiredRights: ['read'] } })
  s.lease('t1', 'a')
  s.no(/not enforced: read/, 'activation.start', 'engine', { activation: 'x', agent: 'a', task: 't1', action: 'produce', model: 'x', estimate: 1, capabilities: shell })
})

test('two connections and six processes: one lease per task, never more calls than slots or budget', async () => {
  const file = scratch()
  const agents = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6']
  const s = setup({ file, agents, tasks: Array.from({ length: 6 }, () => ({})), budget: { maxConcurrent: 3, tokens: 100000 } })
  const at = String(Date.now() + 700)
  const results = await Promise.all(agents.map(name => child('race', file, name, at)))
  for (const r of results) assert.equal(r.code, 0, r.err)
  const got = results.flatMap(r => JSON.parse(r.out))
  assert.equal(new Set(got.map(g => g.task)).size, got.length, 'a task was leased twice')
  assert.equal(s.view().inFlight().length, got.filter(g => g.started).length)
  assert.ok(s.view().inFlight().length <= 3)
  const tokens = s.view().tasks.flatMap(t => t.lease ? [t.lease.token] : [])
  assert.equal(new Set(tokens).size, tokens.length)
  assert.deepEqual(dump(replay(s.engine.events())), dump(s.engine.db))
})

test('a process killed inside a transaction leaves nothing of it', async () => {
  const file = scratch()
  const s = setup({ file })
  const before = dump(s.engine.db)
  const r = await child('crash-commit', file, 'x')
  assert.equal(r.signal, 'SIGKILL', r.err)
  assert.deepEqual(dump(createEngine({ path: file }).db), before)
})

for (const moment of ['afterRecord', 'afterCall']) {
  test(`a runtime killed ${moment}: the call is unknown, keeps its slot and is not run twice`, async () => {
    const file = scratch()
    const r = await child('crash-run', file, moment, '3')
    assert.equal(r.signal, 'SIGKILL', r.err)
    const clock = logicalClock(10 ** 9) // long after: every lease has expired
    const engine = createEngine({ path: file, clock })
    const mission = 'sim-hive-3'
    const lost = engine.view(mission).inFlight()
    assert.ok(lost.length > 0)
    // The new process has no handle on the old calls.
    const adapter = createScripted({ clock, seed: 3 })
    const options = { model: 'scripted', estimate: 12000 }
    const resumed = await createRuntime({ engine, adapter, mission, policy: POLICIES.hive(options) }).drive()
    const view = engine.view(mission)
    for (const old of lost) assert.equal(view.activation(old.id).state, 'unknown')
    for (const old of lost) if (old.task) assert.ok(!view.activations.some(a => a.task === old.task && a.started >= 10 ** 9), 'run twice')
    assert.ok(['SUSPENDED', 'PARTIAL', 'BLOCKED'].includes(resumed.status), resumed.status)
    // Once the end of the old processes is established, the mission can go on.
    for (const old of view.inFlight()) assert.ok(engine.execute({ key: `ended:${old.id}`, type: 'activation.finish', mission, author: 'engine', payload: { activation: old.id, outcome: 'ended', usage: null } }).ok || view.status)
    assert.deepEqual(dump(replay(engine.events())), dump(engine.db))
  })
}
