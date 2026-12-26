// The evidence behind a task (independent dimensions, not a ladder) and the vocabulary of costs (issue #9). The report read the journal only. Run: node --test scripts/ci/test-value.mjs
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { setup } from './core/setup.mjs'
import { DIMENSIONS, summarise, valueOfTasks } from '../../core/value.mjs'
import { report, COST_VOCABULARY, COST_CATEGORY, costCategory, weightedTokens, WEIGHT_POLICY, observed } from '../../core/measures.mjs'
import { WEIGHTS } from '../../core/resources.mjs'
import { RULE } from '../../core/observations.mjs'

/** A mission in which each task has a different mix of evidence. Reproducible: built through the engine, no path of any machine. */
function mixed() {
  const s = setup({ mode: 'hive', agents: ['a', 'b'], tasks: Array.from({ length: 7 }, () => ({})) })
  const check = (task, extra = {}) => s.ok('check.record', 'engine', { task, revision: s.view().task(task).revision, activation: `chk-${task}`, command: 'npm test', pass: true, trivial: false, code: 0, signals: [], signature: null, measure: null, files: [], ...extra })
  const run = (task, { checks = [], verdict } = {}) => { s.deliver(task, 'a', `act-${task}`); for (const c of checks) check(task, c); if (verdict) s.ok(...s.verdict(task, ...verdict)) }
  run('t1', { checks: [{ source: 'author' }] }) // verified technically, still waiting for the person
  run('t2', { verdict: ['user', 'user', 'pass'] }) // accepted by the person, nothing ran
  run('t3', { verdict: ['b', 'independent_review', 'pass'] }) // reviewed by another agent, no test executed
  run('t4', { checks: [{ source: 'person' }], verdict: ['engine', 'test', 'pass'] }) // a command the person chose
  run('t5') // delivered, nothing else: only the author's word
  run('t6', { checks: [{ source: 'author' }], verdict: ['b', 'independent_review', 'pass'] }) // several forms of proof
  run('t7', { checks: [{ source: 'person', trivial: true }] }) // a check that proves nothing
  return s
}
const current = (s, task) => valueOfTasks(s.engine.events()).get(task).current
const statuses = (c) => [c.technical.status, c.review.status, c.requirements.status, c.human.status]

test('dimensions are independent: no proof implies another', () => {
  const s = mixed()
  assert.deepEqual(DIMENSIONS, ['technical', 'review', 'requirements', 'human'])
  assert.deepEqual(statuses(current(s, 't1')), ['passed', 'not-evaluated', 'not-evaluated', 'not-evaluated'], 'checked, awaiting the person: still counted, whatever the closure')
  assert.deepEqual(statuses(current(s, 't2')), ['not-evaluated', 'not-evaluated', 'not-evaluated', 'passed'], 'accepted by the person with no technical check: not a verified check')
  assert.deepEqual(statuses(current(s, 't3')), ['not-evaluated', 'passed', 'not-evaluated', 'not-evaluated'], 'a review is not a deterministic check')
  assert.deepEqual(statuses(current(s, 't5')), ['not-evaluated', 'not-evaluated', 'not-evaluated', 'not-evaluated'], 'no proof at all: unknown, not failed')
  assert.deepEqual(statuses(current(s, 't6')), ['passed', 'passed', 'not-evaluated', 'not-evaluated'], 'two forms on one task, neither implying the other nor the human one')
  assert.equal(current(s, 't5').declared.delivered, true)
})

test('a command the person chose is a technical check with its provenance, not an evaluation of the requirements', () => {
  const s = mixed()
  const c = current(s, 't4')
  assert.equal(c.technical.status, 'passed')
  assert.deepEqual(c.technical.commandChosenBy, ['person'])
  assert.equal(c.technical.reachesRequirements, false)
  assert.deepEqual(c.requirements, { status: 'not-evaluated', evaluator: null }, 'no external evaluation is available in the journal: none is invented')
  assert.deepEqual(current(s, 't1').technical.commandChosenBy, ['author'])
  assert.equal(current(s, 't7').technical.status, 'not-evaluated', 'a trivial check shows nothing')
  assert.equal(current(s, 't7').technical.trivial, 1)
})

test('the value is computed whether or not the task is closed', () => {
  const s = mixed()
  const v = valueOfTasks(s.engine.events())
  assert.equal(v.get('t1').closedBy, null)
  assert.equal(v.get('t1').current.technical.status, 'passed')
  const sum = summarise(s.engine.events())
  assert.equal(sum.tasks, 7)
  assert.equal(sum.closed, 4)
  assert.deepEqual(sum.dimensions.technical, { passed: 3, failed: 0, notEvaluated: 4, obsolete: 0, historicalPassed: 0, historicalFailed: 0 })
  assert.deepEqual([sum.dimensions.review.passed, sum.dimensions.human.passed, sum.dimensions.requirements.passed], [2, 1, 0])
  assert.deepEqual([sum.noEvidence, sum.noPassingEvidence, sum.positiveEvidence, sum.negativeEvidence], [2, 2, 5, 0], 't5 and t7 have nothing evaluated')
  assert.equal(sum.overlapping, true)
  assert.deepEqual(summarise([]).dimensions.technical, { passed: 0, failed: 0, notEvaluated: 0, obsolete: 0, historicalPassed: 0, historicalFailed: 0 })
})

test('evidence of an earlier revision stays history; one overtaken by later changes is obsolete', () => {
  const check = (revision, pass = true) => ({ type: 'check.recorded', payload: { task: 't', revision, pass, trivial: false, source: 'person' } })
  const refused = { type: 'task.refused', payload: { task: 't', revision: 2, method: 'test', reviewer: 'engine' } }
  const delivered = { type: 'task.delivered', payload: { task: 't', agent: 'a' } }
  // Revision 1 passed a check but a reviewer refused it; revision 2 has nothing yet: the old pass is history, not current.
  const refusedByReview = { type: 'task.refused', payload: { task: 't', revision: 2, method: 'independent_review', reviewer: 'b' } }
  let v = valueOfTasks([delivered, check(1), refusedByReview]).get('t')
  assert.equal(v.revision, 2)
  assert.deepEqual(statuses(v.current), ['not-evaluated', 'not-evaluated', 'not-evaluated', 'not-evaluated'])
  assert.deepEqual([v.history[0].revision, v.history[0].technical.status, v.history[0].review.status, v.history[0].applicable], [1, 'passed', 'failed', false])
  assert.deepEqual(summarise([delivered, check(1), refusedByReview]).dimensions.technical, { passed: 0, failed: 0, notEvaluated: 1, obsolete: 0, historicalPassed: 1, historicalFailed: 0 })
  assert.equal(summarise([delivered, check(1), refused]).noPassingEvidence, 1)
  // A change that overtakes the delivery makes its evidence obsolete: it no longer counts as passed.
  const overtaken = [delivered, check(1), { type: 'task.overtaken', payload: { task: 't', by: 'u' } }]
  v = valueOfTasks(overtaken).get('t')
  assert.deepEqual([v.applicable, v.obsolete, v.current.technical.status], [false, true, 'passed'])
  assert.deepEqual(summarise(overtaken).dimensions.technical, { passed: 0, failed: 0, notEvaluated: 0, obsolete: 1, historicalPassed: 0, historicalFailed: 0 })
  assert.equal(summarise(overtaken).noPassingEvidence, 1)
  // A failing check on the current revision is a failure, not a missing proof.
  assert.equal(valueOfTasks([delivered, check(1, false)]).get('t').current.technical.status, 'failed')
  // A fresh delivery clears the obsolescence.
  assert.equal(valueOfTasks([...overtaken, delivered]).get('t').obsolete, false)
})

test('closure resets with the revision; a new delivery archives old evidence; failures are kept in history and apart from absence', () => {
  const task = { task: 't' }
  const ev = (type, payload = {}) => ({ type, payload: { ...task, ...payload } })
  const check = (revision, pass) => ev('check.recorded', { revision, pass, trivial: false, source: 'author' })
  const delivered = ev('task.delivered', { agent: 'a' })
  // Accepted, then the user refuses/reopens: no longer closed, the pass stays history.
  const accepted = [delivered, check(1, true), ev('task.accepted', { proof: { method: 'test', revision: 1 } })]
  assert.equal(valueOfTasks(accepted).get('t').closedBy, 'test')
  const reopened = [...accepted, ev('task.reopened', { revision: 2 })]
  assert.equal(valueOfTasks(reopened).get('t').closedBy, null)
  assert.equal(valueOfTasks([...accepted, ev('task.refused', { revision: 2, method: 'user' })]).get('t').closedBy, null)
  // Overtaken, then delivered again WITHOUT a new check: the old pass is not applicable again.
  const redelivered = [delivered, check(1, true), ev('task.overtaken', { by: 'u' }), delivered]
  let v = valueOfTasks(redelivered).get('t')
  assert.deepEqual([v.obsolete, v.current.technical.status, v.history.length, v.history[0].superseded, v.history[0].technical.status], [false, 'not-evaluated', 1, true, 'passed'])
  assert.equal(summarise(redelivered).dimensions.technical.historicalPassed, 1)
  assert.equal(summarise(redelivered).positiveEvidence, 0)
  // ...and a new check on the new delivery counts.
  assert.equal(valueOfTasks([...redelivered, check(1, true)]).get('t').current.technical.status, 'passed')
  // A failed check is evidence (negative), distinct from no evidence and from passing evidence; a failed history is kept.
  const failed = summarise([delivered, check(1, false)])
  assert.deepEqual([failed.noEvidence, failed.negativeEvidence, failed.positiveEvidence, failed.noPassingEvidence], [0, 1, 0, 1])
  const bare = summarise([delivered])
  assert.deepEqual([bare.noEvidence, bare.negativeEvidence, bare.noPassingEvidence], [1, 0, 1])
  const afterFailure = summarise([delivered, check(1, false), ev('task.refused', { revision: 2, method: 'test' })])
  assert.deepEqual([afterFailure.dimensions.technical.historicalFailed, afterFailure.dimensions.technical.historicalPassed, afterFailure.noEvidence], [1, 0, 1])
})

test('the report divides by what passed on each dimension: overlapping averages, not an attribution and not a partition', () => {
  const s = mixed()
  const r = report(s.engine.events())
  assert.equal(r.value.dimensions.technical.passed, 3)
  const pv = r.efficiency.perVerified
  assert.deepEqual(Object.keys(pv), ['technical', 'review', 'requirements', 'human'])
  assert.deepEqual([pv.technical.tasks, pv.review.tasks, pv.requirements.tasks, pv.human.tasks], [3, 2, 0, 1])
  const whole = r.tokens.x.output.value
  assert.equal(pv.technical.tokens.x.output, whole / 3)
  assert.equal(pv.human.tokens.x.output, whole / 1)
  assert.equal(pv.requirements.tokens.x.output, null, 'no task evaluated against external requirements: unknown, never a division by zero')
  assert.equal(pv.requirements.latencyMs, null)
  assert.equal(r.value.overlapping, true)
  // Nothing at all: unknown everywhere.
  const none = setup({ mode: 'hive', agents: ['a'], tasks: [{}] })
  none.deliver('t1', 'a', 'x1')
  const empty = report(none.engine.events())
  assert.deepEqual([empty.efficiency.perVerified.technical.tasks, empty.efficiency.perVerified.technical.latencyMs], [0, null])
})

test('the vocabulary of costs: every term of ADAPTIVE points at a place of the report, and what is missing stays unknown', () => {
  const s = mixed()
  const r = report(s.engine.events())
  for (const [term, { core }] of Object.entries(COST_VOCABULARY)) {
    const head = core.match(/report\(\)\.(\w+)/)?.[1]
    if (head) assert.ok(head in r, `${term}: report().${head} exists`)
  }
  assert.deepEqual(Object.keys(COST_VOCABULARY), ['rawTokens', 'hiddenTokens', 'weightedTokens', 'money', 'quota', 'time', 'hardware', 'contextControlled', 'contextProvider'])
  // Categories of cost: documentary capitalisation is apart from coordination; an action nobody listed stays unknown, never production.
  assert.deepEqual([...new Set(Object.values(COST_CATEGORY))].sort(), ['capitalisation', 'coordination', 'production', 'repairs', 'verification'])
  assert.deepEqual(['produce', 'repair', 'verify', 'discuss', 'consolidate', 'unheard-of', undefined].map(costCategory), ['production', 'repairs', 'verification', 'coordination', 'capitalisation', 'unknown', 'unknown'])
  assert.ok('production' in r.costCategories && 'verification' in r.costCategories)
  // Weighted tokens: an explicit policy; unknown when the provider did not say, never 0.
  assert.deepEqual(WEIGHTS, { input: 1, cacheRead: 0.1, cacheWrite: 1, output: 5 })
  assert.equal(weightedTokens({ usage: { input: 1000, output: 100, cacheRead: 500 } }), 1000 + 500 + 50)
  assert.equal(weightedTokens({ usage: { input: 1000, output: 100 } }, { input: 1, output: 1 }), 1100, 'another policy gives another figure: the policy is named')
  assert.equal(weightedTokens({ usage: { input: 1000 } }), null)
  assert.equal(weightedTokens({ usage: null }), null)
  // The report carries the policy with the figure, per encoding; the total across tokenizers says what it is.
  assert.deepEqual(r.weightedTokens.policy, WEIGHT_POLICY)
  assert.deepEqual(WEIGHT_POLICY.coefficients, WEIGHTS)
  assert.ok('x' in r.weightedTokens.byEncoding)
  assert.match(r.weightedTokens.internalTotalNote, /internal budget figure, not a physical measure/)
  assert.deepEqual(Object.values(r.costCategories).map(c => c.weighted.policy), Object.values(r.costCategories).map(() => WEIGHT_POLICY))
})

test('deterministic operations are costs too, counted in their category with their duration', () => {
  const events = [
    { type: 'mission.created', at: 0, payload: { params: {} } },
    { type: 'activation.started', at: 1, payload: { activation: 'a1', agent: 'a', task: 't', action: 'verify', kind: 'tool', model: null } },
    { type: 'activation.finished', at: 5, payload: { activation: 'a1', outcome: 'ok', usage: { durationMs: 4 } } },
    { type: 'activation.started', at: 6, payload: { activation: 'a2', agent: 'a', task: 't', action: 'mystery', kind: 'tool', model: null } },
    { type: 'activation.finished', at: 8, payload: { activation: 'a2', outcome: 'ok', usage: { durationMs: 2 } } },
  ]
  const c = report(events).costCategories
  assert.deepEqual([c.verification.deterministicCalls, c.verification.modelCalls, c.verification.deterministicMs.value], [1, 0, 4])
  assert.equal(c.unknown.deterministicCalls, 1, 'an unlisted action stays unknown')
  assert.equal(c.production, undefined)
})

test('the raw success rate of observed() is named raw: it is not the rate of admissible observations', () => {
  const events = [{ type: 'activation.started', at: 1, payload: { activation: 'a', agent: 'x', task: 't', action: 'produce', model: 'm' } },
    { type: 'activation.finished', at: 2, payload: { activation: 'a', outcome: 'ok', usage: { input: 1, output: 1 } } },
    { type: 'competency.observed', at: 3, payload: { model: 'm', ok: true, method: 'self' } }]
  const o = observed(events).m
  assert.equal(o.rawSuccessRate, 1)
  assert.equal(o.rawVerdicts, 1)
  assert.equal('success' in o, false, 'the ambiguous name is gone')
})


test('observed() also gives the rate of the ADMISSIBLE observations, replayed from the journal with the rule of core/observations.mjs, and its version (#16)', () => {
  const obs = (extra, at) => ({ type: 'competency.observed', mission: 'm1', at, payload: { model: 'm', agent: 'a', domain: 'd', ok: true, method: 'test', task: 't', revision: 1, ...extra } })
  const events = [
    { type: 'activation.started', at: 0, payload: { activation: 'a0', agent: 'a', task: 't0', action: 'produce', model: 'm' } },
    { type: 'activation.finished', at: 0.5, payload: { activation: 'a0', outcome: 'ok', usage: { input: 1, output: 1 } } },
    obs({ method: 'self', task: 't0' }, 1),                                                          // the author's own word: not admissible
    obs({ task: 't1', proof: 'engine-check' }, 2),                                                   // counted, a success
    obs({ task: 't1', proof: 'engine-check' }, 3),                                                   // twin of the previous one: not counted
    obs({ task: 't2', ok: false, origin: 'environment', certainty: 'established' }, 4),            // the environment's fault: not admissible
    obs({ task: 't3', ok: false, origin: 'product', certainty: 'judged' }, 5),                      // counted, a failure
    { type: 'check.recorded', mission: 'm1', at: 6, payload: { task: 't4', revision: 1, pass: false, origin: 'product', certainty: 'established' } },
    obs({ task: 't4', ok: false }, 7),                                                               // an old event without origin: read from the failed check seen before it: counted, a failure
    obs({ task: 't5', ok: false }, 8),                                                               // an old event, no check: origin unknown, not admissible
  ]
  const o = observed(events).m
  assert.equal(o.rawVerdicts, 7)
  assert.equal(o.rawSuccessRate, 3 / 7, 'the raw rate counts all of them')
  assert.equal(o.admissibleVerdicts, 3)
  assert.equal(o.admissibleSuccessRate, 1 / 3, 'one success of the three that count')
  assert.equal(o.rule, RULE, 'the version of the rule that decided')
  assert.equal(observed([events[0], events[1], obs({ method: 'self' }, 1)]).m.admissibleSuccessRate, null, 'nothing admissible: no rate, not zero')
})
