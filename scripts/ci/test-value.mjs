// The value behind an acceptance and the vocabulary of costs (issue #9). The levels and the report read the journal only. Run: node --test scripts/ci/test-value.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { setup } from './core/setup.mjs'
import { LEVELS, summarise, valueOfTasks } from '../../core/value.mjs'
import { report, COST_VOCABULARY, COST_CATEGORY, costCategory, weightedTokens } from '../../core/measures.mjs'
import { WEIGHTS } from '../../core/resources.mjs'

/** A mission with one task per way of being accepted. */
function accepted() {
  const s = setup({ mode: 'hive', agents: ['a', 'b'], tasks: Array.from({ length: 6 }, () => ({})) })
  const check = (task, extra = {}) => s.ok('check.record', 'engine', { task, revision: s.view().task(task).revision, activation: `chk-${task}`, command: 'npm test', pass: true, trivial: false, code: 0, signals: [], signature: null, measure: null, files: [], ...extra })
  const accept = (task, author, method, checks = []) => { s.deliver(task, 'a', `act-${task}`); for (const c of checks) check(task, c); s.ok(...s.verdict(task, author, method, 'pass')) }
  accept('t1', 'b', 'independent_review') // another agent read it
  accept('t2', 'user', 'user') // the person accepted
  accept('t3', 'engine', 'test', [{ source: 'author' }]) // the check the author proposed
  accept('t4', 'engine', 'test', [{ source: 'person' }]) // the check the person chose
  accept('t5', 'engine', 'test', [{ source: 'person', trivial: true }]) // a check that proves nothing
  accept('t6', 'engine', 'test', [{}]) // a check whose source is not recorded
  return s
}

test('the levels: what was shown behind each acceptance, the highest reached', () => {
  assert.deepEqual(LEVELS, ['none', 'internal', 'external', 'human'])
  const s = accepted()
  const by = Object.fromEntries([...valueOfTasks(s.engine.events()).entries()].map(([k, v]) => [k, v.level]))
  assert.deepEqual(by, { t1: 'internal', t2: 'human', t3: 'internal', t4: 'external', t5: 'none', t6: 'internal' })
  assert.equal(valueOfTasks(s.engine.events()).get('t1').independentReview, true)
})

test('a task counts for every level up to its own; the person\'s absence is not a failure', () => {
  const s = accepted()
  const sum = summarise(s.engine.events())
  assert.equal(sum.accepted, 6)
  assert.deepEqual(sum.byLevel, { none: 1, internal: 3, external: 1, human: 1 })
  assert.deepEqual(sum.atLeast, { none: 6, internal: 5, external: 2, human: 1 })
  assert.deepEqual(summarise([]), { accepted: 0, byLevel: { none: 0, internal: 0, external: 0, human: 0 }, atLeast: { none: 0, internal: 0, external: 0, human: 0 } })
})

test('a check of another revision, or run after the acceptance, shows nothing about it', () => {
  const events = [
    { type: 'check.recorded', payload: { task: 't', revision: 1, pass: true, trivial: false, source: 'person' } },
    { type: 'task.accepted', payload: { task: 't', proof: { method: 'test', revision: 2 } } },
    { type: 'check.recorded', payload: { task: 't', revision: 2, pass: true, trivial: false, source: 'person' } },
  ]
  assert.equal(valueOfTasks(events).get('t').level, 'none')
})

test('the report divides by what was verified, not only by what was accepted', () => {
  const s = accepted()
  const r = report(s.engine.events())
  assert.equal(r.value.accepted, 6)
  assert.deepEqual(r.value.atLeast, { none: 6, internal: 5, external: 2, human: 1 })
  assert.equal(r.efficiency.perVerified.internal.tasks, 5)
  assert.equal(r.efficiency.perVerified.external.tasks, 2)
  assert.equal(r.efficiency.perVerified.human.tasks, 1)
  const perAccepted = r.efficiency.tokens.x.output
  assert.ok(perAccepted !== null)
  assert.equal(r.efficiency.perVerified.external.tokens.x.output, perAccepted * 6 / 2, 'the same cost over fewer tasks: two reports no longer say the same thing')
  assert.ok(r.efficiency.perVerified.human.tokens.x.output > r.efficiency.perVerified.external.tokens.x.output)
  // Nothing verified: unknown, never a division by zero.
  const none = setup({ mode: 'hive', agents: ['a'], tasks: [{}] })
  none.deliver('t1', 'a', 'x1')
  const empty = report(none.engine.events()).efficiency.perVerified
  assert.deepEqual([empty.internal.tasks, empty.internal.weightedTokens, empty.human.latencyMs], [0, null, null])
})

test('the vocabulary of costs: every term of ADAPTIVE points at a place of the report, and what is missing stays unknown', () => {
  const s = accepted()
  const r = report(s.engine.events())
  for (const [term, { core }] of Object.entries(COST_VOCABULARY)) {
    const head = core.match(/report\(\)\.(\w+)/)?.[1]
    if (head) assert.ok(head in r, `${term}: report().${head} exists`)
  }
  assert.deepEqual(Object.keys(COST_VOCABULARY), ['rawTokens', 'hiddenTokens', 'weightedTokens', 'money', 'quota', 'time', 'hardware', 'contextControlled', 'contextProvider'])
  // Categories of cost: production, repairs, verification, coordination.
  assert.deepEqual([...new Set(Object.values(COST_CATEGORY))].sort(), ['coordination', 'production', 'repairs', 'verification'])
  assert.deepEqual(['produce', 'repair', 'verify', 'discuss', 'unheard-of'].map(costCategory), ['production', 'repairs', 'verification', 'coordination', 'production'])
  assert.ok('production' in r.costCategories && 'verification' in r.costCategories)
  // Weighted tokens: an explicit policy; unknown when the provider did not say, never 0.
  assert.deepEqual(WEIGHTS, { input: 1, cacheRead: 0.1, cacheWrite: 1, output: 5 })
  assert.equal(weightedTokens({ usage: { input: 1000, output: 100, cacheRead: 500 } }), 1000 + 500 + 50)
  assert.equal(weightedTokens({ usage: { input: 1000, output: 100 } }, { input: 1, output: 1 }), 1100, 'another policy gives another figure: the policy is named')
  assert.equal(weightedTokens({ usage: { input: 1000 } }), null)
  assert.equal(weightedTokens({ usage: null }), null)
  assert.equal(r.weightedTokens.value === null || typeof r.weightedTokens.value === 'number', true)
})

test('on the journal of the SOLO 0.4.0 trial the report separates the levels (skipped where the benchmark repository is absent)', { skip: !existsSync('/mnt/DATAPOCALYPSE/git/MYRMIND-BENCH/results/essai-solo-040/essai-solo-040-A-hydrosim-base-agent-r1/events-build.jsonl') && 'no trial journal' }, () => {
  const events = readFileSync('/mnt/DATAPOCALYPSE/git/MYRMIND-BENCH/results/essai-solo-040/essai-solo-040-A-hydrosim-base-agent-r1/events-build.jsonl', 'utf8').trim().split('\n').map(l => JSON.parse(l))
  const sum = summarise(events)
  // The trial: the engine ran a check the author proposed; nobody accepted it yet, so the task is not accepted and no level is claimed.
  assert.equal(sum.byLevel.human, 0)
  assert.equal(sum.byLevel.external, 0)
  assert.equal(report(events).value.atLeast.human, 0)
})
