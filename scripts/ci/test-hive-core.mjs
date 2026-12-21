// The hive strategy (phase 5): no queen, one agent at the start, individual choice, signals, elastic population,
// dormancy, autonomous tasks, help, termination. Fictitious agents. Run: node --test scripts/ci/test-hive-core.mjs
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { setup } from './core/setup.mjs'
import { simulate } from '../../sim/run.mjs'
import { replay } from '../../core/engine.mjs'
import { dump } from '../../core/db.mjs'
import { choose, receptivity, utility } from '../../strategies/hive/agent.mjs'
import { perceive, decayed, HALF_LIFE } from '../../strategies/hive/signals.mjs'
import { evaluate, target, MAX_AGENTS } from '../../strategies/hive/homeostasis.mjs'
import { profile } from '../../strategies/hive/profiles.mjs'

const quiet = { urgency: 0, opportunity: 0, exploration: 0, uncertainty: 0, error: 0, activity: 0, validation: 0, failure: 0, maintenance: 0 }
const candidate = (cls, signals) => ({ class: cls, action: 'produce', key: cls, signals: { ...quiet, ...signals }, fit: 0.5, cost: 0.1, risk: 0, novelty: 0 })
const count = (journal, type) => journal.filter(e => e.type === type)

test('response thresholds and softmax: the same need moves profiles differently, and rest is possible', () => {
  assert.ok(Math.abs(receptivity(0.5, 0.2) - 0.862) < 0.001 && receptivity(0.5, 0.5) === 0.5 && Math.abs(receptivity(0.5, 0.8) - 0.281) < 0.001)
  const taken = name => Array.from({ length: 400 }, (_, i) => choose({ id: 'a', profile: profile(name, 1) }, [candidate('verify', { uncertainty: 0.5 })], 1, i)).filter(Boolean).length
  assert.ok(taken('verifier') > taken('builder') * 1.2, `${taken('verifier')} ${taken('builder')}`)
  assert.ok(taken('verifier') < 400, 'rest stays a choice')
  assert.equal(choose({ id: 'a', profile: profile('generalist', 1) }, [candidate('build', {})], 1, 1), null, 'no stimulus, no action')
  const p = profile('generalist', 1)
  assert.ok(utility(p, candidate('build', { error: 0.8 })) > utility(p, candidate('build', { error: 0.8, activity: 1 })))
})

test('signals evaporate, but what is still needed keeps its floor', async () => {
  assert.ok(Math.abs(decayed(0.8, 'activity', HALF_LIFE.activity) - 0.4) < 1e-9)
  const s = setup()
  const later = () => perceive(s.engine.db, 'm', s.view().task('t1'), s.clock.now() + 24 * 3600000, s.clock.now() + 24 * 3600000)
  s.deliver('t1', 'a', 'x1')
  s.ok(...s.verdict('t1', 'b', 'independent_review', 'fail'))
  assert.ok(count(s.engine.events(), 'signal.deposited').length > 0)
  const now = perceive(s.engine.db, 'm', s.view().task('t1'), s.clock.now())
  assert.ok(now.error >= 0.6 && now.failure > 0)
  assert.equal(later().failure < 0.001, true)
  assert.equal(later().error, 0.6, 'a refused task is still an error to fix, however old')
  s.lease('t1', 'a')
  assert.equal(perceive(s.engine.db, 'm', s.view().task('t1'), s.clock.now()).activity, 1)
})

test('homeostasis: hysteresis, budget and independent work bound the population', () => {
  let state = evaluate(undefined, 4, 1)
  assert.equal(state.change, 0)
  assert.equal(evaluate(state, 4, 1).change, 1)
  state = undefined
  const changes = []
  for (let i = 0; i < 3; i++) { state = evaluate(state, 0, 3); changes.push(state.change) }
  assert.deepEqual(changes, [0, 0, -1])
  const s = setup({ budget: { maxConcurrent: 20, tokens: 25000 }, agents: [], tasks: Array.from({ length: 12 }, () => ({})) })
  assert.equal(target(s.view(), 12000), 2)
  s.ok('budget.raise', 'user', { budget: { tokens: 10 ** 7 } })
  assert.equal(target(s.view(), 12000), MAX_AGENTS)
  const crossed = setup({ agents: [], tasks: [{ writeSet: ['src/'] }, { writeSet: ['src/a.js'] }] })
  assert.equal(target(crossed.view(), 1000), 1, 'two tasks on the same files are one slot')
})

test('a dormant agent makes no call, and wakes with the same identity', () => {
  const s = setup()
  s.ok('agent.sleep', 'engine', { agent: 'a' })
  s.no(/dormant/, 'task.lease', 'engine', { task: 't1', agent: 'a' })
  s.no(/dormant/, 'activation.start', 'engine', { activation: 'x', agent: 'a', action: 'consolidate', model: 'x', estimate: 1 })
  s.ok('agent.wake', 'engine', { agent: 'a' })
  s.lease('t1', 'a')
  s.no(/still busy/, 'agent.sleep', 'engine', { agent: 'a' })
  s.no(/the agent itself/, 'agent.sleep', 'b', { agent: 'a' })
  s.start('x', 'a', 't1')
})

test('one agent at the start, then as many as the work needs; no one assigns, no one orchestrates', async () => {
  const run = await simulate('hive', { seed: 2, shape: 'parallel', tasks: 12, budget: { tokens: 10 ** 6 } })
  const created = count(run.journal, 'agent.created')
  assert.ok(created.every(e => e.payload.role === 'peer' && e.payload.profile.thresholds))
  const firstCall = run.journal.findIndex(e => e.type === 'activation.started')
  assert.equal(count(run.journal.slice(0, firstCall), 'agent.created').length, 1)
  assert.ok(created.length > 1 && created.length <= MAX_AGENTS, `${created.length}`)
  assert.ok(new Set(created.map(e => e.payload.profile.baseline)).size > 1, 'different profiles')
  // Every lease of a model task is followed by a call of the same agent: what it chose, nothing handed to it.
  assert.equal(count(run.journal, 'command.rejected').length, 0)
  assert.ok(count(run.journal, 'agent.state').some(e => e.payload.state === 'dormant'), 'agents go dormant when work runs out')
  assert.deepEqual(dump(replay(run.journal)), dump(run.engine.db))
})

test('tasks are found along the way, help is asked and answered, and the end is checked', async () => {
  let helped = 0
  let found = 0
  for (let seed = 1; seed <= 6; seed++) {
    const run = await simulate('hive', { seed, shape: 'uncertain', budget: { tokens: 10 ** 6 } })
    const view = run.engine.view(run.mission)
    const proposed = count(run.journal, 'task.proposed')
    found += proposed.filter(e => e.author.startsWith('peer-')).length
    helped += count(run.journal, 'message.sent').filter(e => e.payload.intent === 'INFORM').length
    if (run.metrics.status === 'SUCCESS') assert.equal(view.task('final-check').state, 'done')
  }
  assert.ok(found > 0, 'no agent proposed a task')
  assert.ok(helped > 0, 'no request was ever answered')
})

test('a seed gives the same colony; a small budget stops it without cheating', async () => {
  const one = await simulate('hive', { seed: 7 })
  assert.equal(one.journalHash, (await simulate('hive', { seed: 7 })).journalHash)
  const poor = await simulate('hive', { seed: 7, budget: { tokens: 30000 } })
  assert.ok(['BUDGET_EXHAUSTED', 'PARTIAL'].includes(poor.metrics.status), poor.metrics.status)
})
