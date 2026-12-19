// Issue #5: what is spent producing, repairing, verifying, coordinating and capitalising, in the four organisations.
// A stand-in plays the model: its first delivery is wrong, the check fails, the work is repaired. No account, no network.
// Run: node --test scripts/ci/test-costs.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { authorise } from './core/home.mjs'
import { runMission, open } from '../../app/mission.mjs'
import { report, costCategory, COST_CATEGORY } from '../../core/measures.mjs'
import { confined } from '../../adapters/sandbox.mjs'

const MODES = ['agent', 'subagents', 'squad', 'hive']
const empty = { read: [], files: [], summary: 'done', lesson: '', blocked: '', tasks: [] }
const project = () => { const dir = mkdtempSync(join(tmpdir(), 'myrmind-c-')); writeFileSync(join(dir, 'sum.sh'), 'echo $(( $1 - $2 ))\n'); authorise(dir); return dir }
/** A model whose first delivery is wrong and whose later ones are right. */
const model = () => {
  let delivered = 0
  return ({ schema }) => {
    if (schema.properties.verdict) return { read: [], verdict: 'pass', reasons: 'ok' }
    if (schema.properties.text) return { read: [], text: 'ok' }
    if (!schema.properties.files) return { read: [], tasks: [{ task: 'fix', title: 'fix sum', writeSet: ['sum.sh'], deps: [] }] }
    delivered++
    return { ...empty, files: [{ path: 'sum.sh', content: delivered === 1 ? 'echo $(( $1 * $2 ))\n' : 'echo $(( $1 + $2 ))\n' }] }
  }
}
const run = async mode => {
  const dir = project()
  await runMission({ workspace: dir, mode, objective: 'make sum.sh add', test: '[ "$(sh sum.sh 2 3)" = 5 ]', accesses: [{ id: 'a', backend: 'fake', model: 'none', answer: model() }] })
  return report(open(dir).events())
}

for (const mode of MODES) {
  test(`${mode}: production, repairs, verification and coordination are told apart, and they add up to the whole`, { skip: !confined() }, async () => {
    const r = await run(mode)
    const c = r.costCategories
    assert.ok(c.production?.modelCalls >= 1, 'something was produced')
    assert.ok(c.repairs?.modelCalls >= 1, `the failed check was followed by a repair, counted as such: ${JSON.stringify(Object.keys(c))}`)
    assert.ok(c.verification?.deterministicCalls >= 1, 'the checks the engine ran are counted, with no model')
    assert.equal(c.unknown, undefined, 'every action of this mode has a category: nothing is left unknown')
    if (mode !== 'agent') assert.ok(c.coordination?.calls >= 1, 'the organisation coordinated')
    // a partition: each call once, and what is known adds up
    assert.deepEqual(r.costReconciliation, { calls: true, weighted: true, tokens: true })
    assert.equal(Object.values(c).reduce((n, x) => n + x.calls, 0), r.calls)
    // per task: the repair is on the task that was repaired, and the revisions say so
    const repaired = Object.values(r.costByTask).filter(t => t.categories.repairs)
    assert.ok(repaired.length >= 1 && repaired.every(t => t.revisions > 1), 'a repair belongs to a task past its first revision')
    assert.equal(Object.values(r.costByTask).reduce((n, t) => n + t.calls, 0), r.calls, 'every call is under one task, or the mission')
  })
}

test('a call of an unknown action stays unknown, and a production of a later revision is a repair whatever it is named', () => {
  assert.equal(costCategory('teleport'), 'unknown')
  assert.equal(costCategory(undefined), 'unknown')
  for (const a of ['steer', 'decide', 'split', 'organize', 'discuss', 'reply']) assert.equal(costCategory(a), 'coordination', a)
  assert.equal(costCategory('produce', 1), 'production')
  assert.equal(costCategory('produce', 2), 'repairs')
  assert.equal(costCategory('verify', 3), 'verification', 'only a production is turned into a repair by its revision')
  assert.equal(costCategory('consolidate'), 'capitalisation')
  assert.ok(Object.values(COST_CATEGORY).every(x => ['production', 'repairs', 'verification', 'coordination', 'capitalisation'].includes(x)))
})

/** A journal by hand: calls of every kind, one of them without a usage, one without its output tokens. */
const journal = () => {
  let t = 0
  const e = (type, payload) => ({ seq: ++t, at: 1000 + t, type, mission: 'm', payload })
  const call = (activation, action, task, revision, usage) => [e('activation.started', { activation, agent: 'x', task, revision, action, kind: 'cognitive', model: 'a', estimate: 1 }),
    e('activation.finished', { activation, outcome: 'ok', usage })]
  return [e('mission.created', { params: { resources: [{ id: 'a', encoding: 'enc' }] } }),
    ...call('c1', 'produce', 't1', 1, { source: 'measured', input: 100, output: 10 }),
    ...call('c2', 'produce', 't1', 2, { source: 'measured', input: 50, output: 5 }),
    ...call('c3', 'organize', null, null, { source: 'measured', input: 30, output: 3 }),
    ...call('c4', 'consolidate', null, null, { source: 'measured', input: 20, output: 2 }),
    ...call('c5', 'verify', 't1', 2, { source: 'measured', input: 10 }), // no output tokens: unknown
    ...call('c6', 'teleport', 't1', 2, null)] // no usage at all, no known action
}

test('an unknown measure stays unknown in its category and in the total; what is known is kept apart; nothing becomes zero', () => {
  const r = report(journal())
  const c = r.costCategories
  assert.equal(c.production.weighted.internalTotal.value, 100 + 5 * 10, 'production: the call of revision 1 only')
  assert.equal(c.repairs.weighted.internalTotal.value, 50 + 5 * 5, 'the second production is a repair')
  assert.equal(c.verification.weighted.internalTotal.value, null, 'a verification without its output tokens is unknown')
  assert.equal(c.verification.weighted.internalTotal.missing, 1)
  assert.equal(c.unknown.calls, 1, 'an action nobody knows is its own category')
  assert.equal(c.unknown.weighted.internalTotal.value, null)
  assert.equal(r.weightedTokens.internalTotal.value, null, 'the whole is unknown as soon as one term is')
  assert.equal(r.weightedTokens.internalTotal.known, 150 + 75 + 45 + 30, 'what is known is kept, and says it is only part')
  assert.deepEqual(r.costReconciliation, { calls: true, weighted: true, tokens: true }, 'the partition holds with missing measures too')
  assert.deepEqual(Object.keys(r.costByTask).sort(), ['(mission)', 't1'])
  assert.equal(r.costByTask.t1.revisions, 2)
})
