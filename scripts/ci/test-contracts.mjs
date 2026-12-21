// The functional contracts of Solo and Delegation, and what the four modes share: plan revision, no progress,
// controlled reopening after a quarantine. Run: node --test scripts/ci/test-contracts.mjs
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { setup } from './core/setup.mjs'
import { simulate } from '../../sim/run.mjs'
import { replay } from '../../core/engine.mjs'
import { dump } from '../../core/db.mjs'

const MODES = ['agent', 'subagents', 'squad', 'hive']
const of = (journal, type) => journal.filter(e => e.type === type)
const count = (run, fn) => of(run.journal, 'activation.started').filter(e => fn(e.payload)).length

test('a plan is revised with a reason: acyclic, criteria kept, by whoever holds the plan', () => {
  const s = setup({ mode: 'agent', agents: ['solo'], tasks: [{}, { deps: ['t1'] }] })
  s.ok('task.propose', 'solo', { task: 'extra', criteria: ['c1'] })
  s.no(/can not come before/, 'task.amend', 'solo', { task: 't1', deps: ['t2'], reason: 'r' })
  s.no(/depend on it/, 'task.cancel', 'solo', { task: 't1', reason: 'r' })
  s.no(/covered by no task/, 'task.cancel', 'solo', { task: 't2', reason: 'r' })
  s.no(/reason/, 'task.amend', 'solo', { task: 't2', deps: [] })
  s.ok('task.amend', 'solo', { task: 't2', deps: [], reason: 'independent after inspection' })
  assert.equal(s.view().task('t2').state, 'ready')
  s.ok('task.cancel', 'solo', { task: 'extra', reason: 'not needed' })
  s.no(/not revised/, 'task.cancel', 'solo', { task: 'extra', reason: 'r' })
  const d = setup({ mode: 'subagents' })
  d.no(/not yours/, 'task.amend', 'a', { task: 't1', difficulty: 2, reason: 'r' })
  d.ok('task.amend', 'orch', { task: 't1', difficulty: 2, reason: 'r' })
  setup({ mode: 'hive' }).no(/not yours/, 'task.cancel', 'a', { task: 't1', reason: 'r' })
})

test('delegation: a sub-agent works only under its mandate, within its tries, and writes to its parent only', () => {
  const s = setup({ mode: 'subagents', tasks: [{}, {}] })
  s.ok('batch.open', 'orch', { batch: 'b', tasks: ['t1', 't2'] })
  s.no(/mandate/, 'task.lease', 'engine', { task: 't1', agent: 'a' })
  s.no(/only the orchestrator/, 'mandate.set', 'a', { agent: 'a', task: 't1', scope: ['src/1/'] })
  s.no(/for a task/, 'mandate.set', 'orch', { agent: 'a', scope: ['src/1/'] })
  s.ok('mandate.set', 'orch', { agent: 'a', task: 't1', scope: ['src/1/'], maxAttempts: 1 })
  s.no(/mandate/, 'task.lease', 'engine', { task: 't2', agent: 'a' })
  assert.deepEqual([s.view().agent('a').profile.mandate.communication, s.view().agent('a').profile.mandate.wikiSnapshot], ['parent_only', 'b'])
  const token = s.lease('t1', 'b') // the helper mandates b
  s.start('x', 'b', 't1')
  s.finish('x')
  s.ok('task.deliver', 'b', { task: 't1', token, revision: 1, model: 'x' })
  s.ok(...s.verdict('t1', 'orch', 'independent_review', 'fail'))
  s.ok('mandate.set', 'orch', { agent: 'b', task: 't1', scope: ['src/1/'], maxAttempts: 1 })
  s.no(/used up/, 'task.lease', 'engine', { task: 't1', agent: 'b' })
  s.ok('agent.archive', 'orch', { agent: 'b' })
})

test('delegation: the parent does alone what has nothing to run beside it, and says so', async () => {
  const chain = await simulate('subagents', { seed: 2, shape: 'sequential' })
  assert.ok(of(chain.journal, 'plan.noted').some(e => e.payload.kind === 'direct'))
  assert.equal(count(chain, p => p.agent.startsWith('sub-')), 0, 'no sub-agent for a chain')
  const solo = await simulate('agent', { seed: 2, shape: 'sequential' })
  assert.equal(chain.metrics.weightedTokens, solo.metrics.weightedTokens)
  const spread = await simulate('subagents', { seed: 2, shape: 'parallel' })
  assert.ok(count(spread, p => p.agent.startsWith('sub-')) > 0)
  const never = await simulate('subagents', { seed: 2, shape: 'sequential', params: { delegation: { direct: false } } })
  assert.ok(count(never, p => p.agent.startsWith('sub-')) > 0)
})

test('delegation: several deliveries are checked together, and a failed integration opens a correction', async () => {
  const fine = await simulate('subagents', { seed: 3, shape: 'parallel' })
  assert.ok(count(fine, p => p.action === 'integrate') > 0)
  const broken = await simulate('subagents', { seed: 3, shape: 'parallel' }, { world: { integrationFailRate: 1 } })
  assert.ok(of(broken.journal, 'task.proposed').some(e => e.payload.task.startsWith('fix-')))
  assert.equal(of(broken.journal, 'command.rejected').filter(e => !/^budget/.test(e.payload.why)).length, 0)
  assert.ok(broken.metrics.activations > fine.metrics.activations)
})

test('the same work handed in again after a refusal stops the task, in every mode', async () => {
  for (const mode of MODES) {
    const run = await simulate(mode, { seed: 3 }, { world: { stuckRate: 1, skill: 0 } })
    assert.ok(of(run.journal, 'task.stalled').length, mode)
    assert.notEqual(run.metrics.status, 'SUCCESS')
    assert.deepEqual(dump(replay(run.journal)), dump(run.engine.db))
  }
})

test('quarantine: nothing of the faulty result is taken, the user reopens a new revision, the history stays', () => {
  const s = setup({ mode: 'hive', params: { workspace: true }, agents: ['a', 'b'], tasks: [{ writeSet: ['src/a/'] }] })
  const token = s.lease('t1', 'a')
  s.start('x', 'a', 't1')
  s.ok('changes.record', 'engine', { activation: 'x', changes: { modified: ['src/a/f', 'secrets'] } })
  s.finish('x')
  s.no(/not held/, 'task.deliver', 'a', { task: 't1', token, revision: 1, model: 'x' })
  const reopen = { task: 't1', resolution: 'restored', evidence: ['secrets restored, diff empty'], note: 'stray write' }
  s.no(/only the user/, 'task.reopen', 'a', reopen)
  s.no(/only the user/, 'task.reopen', 'engine', reopen)
  s.no(/inspected/, 'task.reopen', 'user', { ...reopen, evidence: [] })
  s.no(/restored or arbitrated/, 'task.reopen', 'user', { ...reopen, resolution: 'ignore' })
  s.ok('task.reopen', 'user', reopen)
  const task = s.view().task('t1')
  assert.deepEqual([task.state, task.revision, task.result, task.proof], ['ready', 2, null, null])
  s.no(/no quarantine/, 'task.reopen', 'user', reopen)
  s.lease('t1', 'b')
  const journal = s.engine.events()
  for (const type of ['changes.recorded', 'task.quarantined', 'task.reopened']) assert.equal(of(journal, type).length, 1, type)
  assert.deepEqual(of(journal, 'task.reopened')[0].payload.activation, 'x')
  assert.deepEqual(dump(replay(journal)), dump(s.engine.db))
})

test('a quarantined call leaves no knowledge, no discovered task and no delivery, in every mode', async () => {
  for (const mode of MODES) {
    const run = await simulate(mode, { seed: 3, shape: 'repetitive', params: { workspace: true } }, { world: { strayRate: 1 } })
    assert.ok(of(run.journal, 'task.quarantined').length, mode)
    for (const type of ['task.delivered', 'claim.asserted', 'task.accepted']) assert.equal(of(run.journal, type).length, 0, `${mode} ${type}`)
  }
})

test('solo and delegation: a question to the user is answered by the user and the task resumes', () => {
  const s = setup({ mode: 'agent', agents: ['solo'] })
  const token = s.lease('t1', 'solo')
  s.start('x', 'solo', 't1')
  s.finish('x')
  s.ok('task.block', 'solo', { task: 't1', token, reason: 'which unit?' })
  s.ok('message.send', 'solo', { to: 'user', intent: 'REQUEST', thread: 'blocked-t1-x', task: 't1', content: 'which unit?' })
  s.no(/from the user/, 'task.answer', 'solo', { task: 't1', content: 'mm' })
  s.ok('task.answer', 'user', { task: 't1', content: 'millimetres' })
  assert.equal(s.view().task('t1').state, 'ready')
})

test('calls to a model are capped apart from tests, and the budget counts with the weights of the mission', () => {
  const s = setup({ mode: 'agent', agents: ['solo'], budget: { maxModelCalls: 1 }, params: { weights: { input: 1, cacheRead: 1, output: 1 } } })
  const token = s.lease('t1', 'solo')
  s.start('x', 'solo', 't1')
  s.finish('x', 'ok', { input: 100, cacheRead: 40, output: 10, reasoning: 4 })
  assert.equal(s.view().activation('x').charged, 150)
  s.ok('task.deliver', 'solo', { task: 't1', token, revision: 1, model: 'x', result: {} })
  s.no(/model calls limit/, 'activation.start', 'engine', { activation: 'y', agent: 'solo', task: 't1', action: 'verify', model: 'x', estimate: 1 })
  s.ok('activation.start', 'engine', { activation: 'z', agent: 'engine', task: 't1', action: 'verify', kind: 'deterministic' })
})

test('knowledge: a report supports nothing, a passed test records a validated result by itself', () => {
  const s = setup({ mode: 'agent', agents: ['solo'] })
  s.ok('claim.assert', 'solo', { claim: 'said', kind: 'method', text: 'the model says so' })
  s.ok('evidence.attach', 'solo', { claim: 'said', type: 'report', ref: 'my word', revision: 1 })
  const status = () => Object.fromEntries(s.engine.db.prepare('SELECT id, status FROM claims').all().map(c => [c.id, c.status]))
  assert.equal(status().said, 'candidate')
  const token = s.lease('t1', 'solo')
  s.start('x', 'solo', 't1')
  s.finish('x')
  s.ok('task.deliver', 'solo', { task: 't1', token, revision: 1, model: 'x', result: {} })
  s.ok(...s.verdict('t1', 'engine', 'test'))
  assert.deepEqual(status(), { said: 'candidate', 'result-m-t1-1': 'validated' })
})
