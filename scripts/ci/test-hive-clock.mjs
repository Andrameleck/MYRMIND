// Issue #35: a mission of the tests reads a deterministic clock, so that its end does not depend on the time of day or on the load.
// Run: node --test scripts/ci/test-hive-clock.mjs
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { authorise } from './core/home.mjs'
import { open } from '../../app/mission.mjs'
import { runMission } from './core/mission.mjs'
import { testClock, TEST_SLOT, SLOT_MS } from './core/clock.mjs'
import { confined } from '../../adapters/sandbox.mjs'

const empty = { read: [], files: [], summary: 'done', lesson: '', blocked: '', tasks: [] }
const model = () => { let delivered = 0
  return ({ schema }) => {
    if (schema.properties.verdict) return { read: [], verdict: 'pass', reasons: 'ok' }
    if (schema.properties.text) return { read: [], text: 'ok' }
    if (!schema.properties.files) return { read: [], tasks: [{ task: 'fix', title: 'fix sum', writeSet: ['sum.sh'], deps: [] }] }
    delivered++
    return { ...empty, files: [{ path: 'sum.sh', content: delivered === 1 ? 'echo $(( $1 * $2 ))\n' : 'echo $(( $1 + $2 ))\n' }] }
  } }
const go = async (mode, extra = {}) => {
  const dir = mkdtempSync(join(tmpdir(), 'myrmind-clock-')); writeFileSync(join(dir, 'sum.sh'), 'echo $(( $1 - $2 ))\n'); authorise(dir)
  const done = await runMission({ workspace: dir, mode, objective: 'make sum.sh add', approval: 'never', test: '[ "$(sh sum.sh 2 3)" = 5 ]', accesses: [{ id: 'a', backend: 'fake', model: 'none', answer: model() }], ...extra })
  return { done, events: open(dir).events() }
}
const shape = ({ done, events }) => JSON.stringify({ status: done.status, types: events.map(e => e.type), epochs: events.filter(e => e.type === 'population.evaluated').map(e => e.payload.epoch) })

test('the clock of the tests: a fixed slot, a fixed step, the same readings in the same order every time', () => {
  const a = testClock(), b = testClock()
  const reads = c => Array.from({ length: 5 }, () => c.now())
  assert.deepEqual(reads(a), reads(b))
  assert.equal(Math.floor(a.now() / SLOT_MS), TEST_SLOT, 'the slot does not move over a mission of a few hundred readings')
  assert.equal(testClock({ slot: 7, step: 3 }).now(), 7 * SLOT_MS)
  const c = testClock(); const first = c.now(); assert.equal(c.now() - first, 1, 'a fixed step')
})

test('the same HIVE mission, twice, ends the same way, with the same events and the same epochs (it would not, on the clock of the day)', { skip: !confined() }, async () => {
  const [one, two] = [await go('hive'), await go('hive')]
  assert.equal(one.done.status, 'SUCCESS', 'the slot of the tests is one where the mission ends as it must')
  assert.equal(shape(one), shape(two))
  assert.ok(one.events.filter(e => e.type === 'population.evaluated').every(e => e.payload.epoch.endsWith(`.${TEST_SLOT}`)), 'every epoch carries the fixed slot')
})

test('the other organisations end the same on this clock, and under CPU load too (a busy loop on every core while a mission runs)', { skip: !confined() }, async () => {
  const stop = Date.now() + 4000
  const workers = []
  const { Worker } = await import('node:worker_threads')
  for (let i = 0; i < 4; i++) workers.push(new Worker('const end = ' + stop + '; while (Date.now() < end) {}', { eval: true }))
  try {
    for (const mode of ['agent', 'subagents', 'squad', 'hive']) {
      const loaded = await go(mode)
      assert.equal(loaded.done.status, 'SUCCESS', `${mode}: under load`)
    }
  } finally { await Promise.all(workers.map(w => w.terminate())) }
  assert.equal(shape(await go('hive')), shape(await go('hive')))
})

test('a wait asked for far in the future is a wait, not a return at once: the adapter caps it instead of letting the timer overflow', async () => {
  const { createAgentAdapter } = await import('../../adapters/agent.mjs')
  const { fakeBackend } = await import('../../adapters/backends/fake.mjs')
  const dir = mkdtempSync(join(tmpdir(), 'myrmind-wait-'))
  const adapter = createAgentAdapter({ workspace: dir, backends: { x: fakeBackend({ answer: async () => { await new Promise(r => setTimeout(r, 400)); return { ...empty } } }) } })
  adapter.start({ activation: 'w-1', agent: 'a', kind: 'cognitive', model: 'x', action: 'produce', task: 't', revision: 1, brief: 'b', prompt: 'p', promptParts: [], writeSet: [], configuration: { group: 'x', modality: 'managed' } })
  const begun = Date.now()
  let returns = 0, done = null
  while (!done) { done = await adapter.next(4_102_444_800_000 + 40000); if (!done) returns++ }   // the year 2100, as the clock of the tests asks
  assert.ok(Date.now() - begun >= 350, 'it waited for the end of the call')
  assert.ok(returns <= 1, `it did not return at once, again and again (${returns} returns)`)
})
