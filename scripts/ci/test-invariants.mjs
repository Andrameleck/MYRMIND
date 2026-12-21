// What must be refused, mode by mode, and what each strategy must never do. Commands are sent as a hostile caller would.
// Run: node --test scripts/ci/test-invariants.mjs
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { setup } from './core/setup.mjs'
import { simulate } from '../../sim/run.mjs'
import { post } from '../../strategies/team/posts.mjs'

const hydrology = post({ hydrology: 0.85 }, 0)
function team() {
  const s = setup({ mode: 'squad', agents: [], tasks: [{ domain: 'hydrology', writeSet: ['src/a/'] }] })
  for (const agent of ['h', 'g']) s.ok('agent.create', 'orch', { agent, role: 'member', parent: 'orch', profile: hydrology })
  s.ok('task.assign', 'orch', { task: 't1', agent: 'h' })
  return s
}

test('team: a mandate narrowed after the assignment stops the lease', () => {
  const s = team()
  s.ok('mandate.set', 'orch', { agent: 'h', scope: ['docs/'] })
  s.no(/mandate/, 'task.lease', 'engine', { task: 't1', agent: 'h' })
})

test('team: an archived member takes no lease and makes no call', () => {
  const s = team()
  s.ok('agent.archive', 'orch', { agent: 'h' })
  s.no(/archived/, 'task.lease', 'engine', { task: 't1', agent: 'h' })
  s.no(/archived/, 'activation.start', 'engine', { activation: 'x', agent: 'h', action: 'discuss', task: 't1', model: 'm', estimate: 10 })
})

test('solo: no second agent and no message to one', () => {
  const s = setup({ mode: 'agent', agents: ['a'] })
  s.no(/single/, 'agent.create', 'engine', { agent: 'z', role: 'chat' })
  s.no(/unknown recipient/, 'message.send', 'a', { to: 'z', intent: 'ASK', content: 'x' })
  s.no(/only the orchestrator/, 'task.assign', 'a', { task: 't1', agent: 'a' })
})

test('delegation: messages go up and down, never across', () => {
  const s = setup({ mode: 'subagents' })
  s.no(/do not write to each other/, 'message.send', 'a', { to: 'b', intent: 'ASK', content: 'x' })
  s.ok('message.send', 'a', { to: 'orch', intent: 'ASK', content: 'blocked: which unit?' })
  s.ok('message.send', 'orch', { to: 'a', intent: 'INFORM', content: 'mm' })
  s.no(/parent/, 'task.verdict', 'a', { task: 't1', verdict: 'pass', method: 'self', evidence: ['e'], revision: 1 })
})

test('hive: nothing lets one agent decide for another', () => {
  const s = setup({ mode: 'hive' })
  s.no(/reserved to the engine/, 'task.lease', 'a', { task: 't1', agent: 'b' })
  s.no(/only the orchestrator/, 'task.assign', 'a', { task: 't1', agent: 'b' })
  s.no(/only the orchestrator/, 'task.transfer', 'a', { task: 't1', agent: 'b', reason: 'r' })
  s.no(/only the orchestrator/, 'mandate.set', 'a', { agent: 'b', scope: ['src/'] })
  s.no(/no role/, 'agent.create', 'engine', { agent: 'o', role: 'orchestrator' })
  s.no(/engine sizes/, 'agent.create', 'a', { agent: 'c', role: 'peer' })
  s.no(/orchestrator records/, 'decision.record', 'a', { decision: 'd' })
  s.no(/the agent itself/, 'agent.sleep', 'a', { agent: 'b' })
  s.no(/engine closes/, 'mission.close', 'a', { status: 'PARTIAL' })
})

test('hive: in a whole run the work spreads by choice, one agent first, at most eight awake', async () => {
  const workers = new Set()
  let slept = 0
  for (let seed = 1; seed <= 10; seed++) {
    const { journal, engine } = await simulate('hive', { seed, shape: 'parallel' })
    const awake = new Set()
    // One agent at the start; a second one needs two evaluations in a row above the population.
    const second = journal.filter(e => e.type === 'agent.created')[1]
    if (second) assert.ok(journal.filter(e => e.type === 'population.evaluated' && e.seq < second.seq).length >= 2)
    for (const e of journal) {
      assert.ok(!['task.assigned', 'decision.recorded', 'agent.profiled'].includes(e.type), e.type)
      if (e.type === 'agent.created') { awake.add(e.payload.agent); assert.equal(e.payload.role, 'peer') }
      if (e.type === 'agent.state') { if (e.payload.state === 'dormant') { awake.delete(e.payload.agent); slept++ } else awake.add(e.payload.agent) }
      if (e.type === 'activation.started') { if (e.payload.agent !== 'engine') workers.add(e.payload.agent) }
      assert.ok(awake.size <= 8)
    }
    engine.close()
  }
  assert.ok(workers.size > 1 && slept > 0, `${workers.size} ${slept}`)
})

test('every mode runs actions without a model, and routes every model call through the declared resources', async () => {
  const resources = [{ id: 'local-a', model: 'm', provider: 'p', access: 'local', adapter: 'scripted', capabilities: [], contextWindow: 100000, maxParallel: 4 }]
  for (const mode of ['agent', 'subagents', 'squad', 'hive']) {
    const script = await simulate(mode, { seed: 2, requirements: { kind: 'deterministic', verifiability: 'test' } })
    assert.equal(script.metrics.status, 'SUCCESS', `${mode} without a model`)
    const routed = await simulate(mode, { seed: 2, params: { resources } })
    const calls = routed.journal.filter(e => e.type === 'activation.started' && e.payload.model)
    assert.ok(calls.length && calls.every(e => e.payload.model === 'local-a'), `${mode} routing`)
    assert.equal(routed.journal.filter(e => e.type === 'command.rejected' && /resource/.test(e.payload.why)).length, 0, mode)
  }
})
