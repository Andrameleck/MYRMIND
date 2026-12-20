// One engine with one mission, for the tests. `run` returns the result, `ok` and `no` assert it.
import assert from 'node:assert/strict'
import { createEngine } from '../../../core/engine.mjs'
import { logicalClock } from '../../../core/util.mjs'

let keys = 0
export function setup({ mode = 'hive', budget = {}, params = {}, agents = ['a', 'b'], tasks = [{}], file, hooks } = {}) {
  const clock = logicalClock(1000)
  const engine = createEngine({ path: file, clock, hooks })
  const run = (type, author, payload, key = `k${++keys}`) => engine.execute({ key, type, mission: 'm', author, payload })
  const ok = (...args) => { const r = run(...args); assert.equal(r.ok, true, r.why); return r }
  const no = (pattern, ...args) => { const r = run(...args); assert.equal(r.ok, false, `${args[0]} was accepted`); assert.match(r.why, pattern); return r }
  ok('mission.create', 'user', { mode, objective: 'o', criteria: tasks.map((_, i) => ({ id: `c${i + 1}` })), budget: { tokens: 100000, maxActivations: 100, maxConcurrent: 4, ...budget }, params })
  const role = { agent: 'chat', subagents: 'worker', squad: 'member', hive: 'peer' }[mode]
  if (mode === 'subagents' || mode === 'squad') ok('agent.create', 'engine', { agent: 'orch', role: 'orchestrator' })
  for (const agent of agents) ok('agent.create', 'engine', { agent, role, parent: 'orch' })
  tasks.forEach((t, i) => ok('task.propose', 'engine', { task: `t${i + 1}`, criteria: [`c${i + 1}`], writeSet: [`src/${i + 1}/`], ...t }))
  const lease = (task, agent) => {
    if (mode === 'subagents' && agent !== 'orch') ok('mandate.set', 'orch', { agent, task, scope: engine.view('m').task(task).writeSet })
    ok('task.lease', 'engine', { task, agent }); return engine.view('m').task(task).lease.token
  }
  const start = (activation, agent, task, action = 'produce', estimate = 1000) => ok('activation.start', 'engine', { activation, agent, task, action, model: 'x', estimate })
  const finish = (activation, outcome = 'ok', usage = { input: 500, output: 100 }) => ok('activation.finish', 'engine', { activation, outcome, usage })
  /** Lease, call, deliver: the task ends in review. */
  const deliver = (task, agent, activation) => {
    const token = lease(task, agent)
    start(activation, agent, task)
    finish(activation)
    ok('task.deliver', agent, { task, token, revision: engine.view('m').task(task).revision, model: 'x', result: {} })
  }
  /** Runs the verification the verdict rests on, when the author can run one, then returns the verdict command. */
  const verdict = (task, author, method, pass = 'pass', evidence = ['e']) => {
    const revision = engine.view('m').task(task).revision
    let execution
    if (method !== 'user' && author !== 'user') {
      const activation = `check-${++keys}`
      const call = method === 'test' ? { agent: 'engine', kind: 'deterministic' } : { agent: author, model: 'x', estimate: 1 }
      if (run('activation.start', 'engine', { activation, task, action: 'verify', ...call }).ok) {
        run('activation.finish', 'engine', { activation, outcome: 'ok', verdict: pass, usage: method === 'test' ? null : { input: 1, output: 0 } })
        execution = activation
      }
    }
    return ['task.verdict', author, { task, method, verdict: pass, evidence, revision, execution }]
  }
  return { engine, clock, run, ok, no, lease, start, finish, deliver, verdict, view: () => engine.view('m') }
}

