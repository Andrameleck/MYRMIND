// Issue #8: the observation mode of the ADAPTIVE mechanisms (off / observe / on), in the four organisations.
// Run: node --test scripts/ci/test-adaptive.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { simulate } from '../../sim/run.mjs'
import { setup } from './core/setup.mjs'
import { replay } from '../../core/engine.mjs'
import { dump } from '../../core/db.mjs'
import { DESCRIPTIVE_EVENTS } from '../../core/sequence.mjs'
import { MECHANISMS, registerRecommender, adaptiveModes, checkAdaptive, admissibleProofs } from '../../core/adaptive.mjs'
import { operationsOf } from '../../core/measures.mjs'

const MODES = ['agent', 'subagents', 'squad', 'hive']
/** A recommender for the tests: on each lease it "recommends" the same agent again, with the admissible proofs it could read as its basis. */
const lease = () => registerRecommender('routing', { on: ['task.leased'], recommend: ({ event, query }) => ({
  subject: { task: event.payload.task }, recommended: { agent: event.payload.agent, rank: 1 }, estimate: 0.1,
  basis: { observations: Number(query('SELECT COUNT(*) AS n FROM observations WHERE counted = 1')[0].n) } }) })
const run = (mode, adaptive, extra = {}) => simulate(mode, { seed: 3, shape: 'mixed', tasks: 8, params: { journalFormat: 2, ...(adaptive ? { adaptive } : {}) }, ...extra })
const decisive = journal => journal.filter(e => !DESCRIPTIVE_EVENTS.includes(e.type)).map(e => {
  const payload = e.type === 'mission.created' ? { ...e.payload, params: { ...e.payload.params, adaptive: undefined } } : e.payload
  return JSON.stringify([e.type, e.mission, e.mode, e.author, e.at, e.version, payload])
})
const state = r => JSON.stringify([r.engine.view(r.mission).tasks.map(t => [t.id, t.state, t.revision, t.producer, t.model, t.assignee]), r.engine.view(r.mission).agents.map(x => [x.id, x.role, x.state]), r.metrics])

test('the default is off, for every mechanism, and what a mission asks is validated', () => {
  assert.deepEqual(Object.values(adaptiveModes(undefined)), Object.keys(MECHANISMS).map(() => 'off'))
  assert.deepEqual(Object.values(adaptiveModes({ adaptive: { routing: 'observe' } })).filter(m => m !== 'off'), ['observe'])
  checkAdaptive(undefined)
  checkAdaptive({ routing: 'off', context: 'observe' })
  assert.throws(() => checkAdaptive({ nothing: 'observe' }), /unknown mechanism/)
  assert.throws(() => checkAdaptive({ routing: 'sometimes' }), /one of off, observe, on/)
  assert.throws(() => checkAdaptive(['routing']), /an object/)
})

test('no mechanism is declared active while it is not implemented: `on` is refused, at the creation of the mission', async () => {
  assert.ok(Object.values(MECHANISMS).every(m => m.implemented === false), 'none is implemented yet')
  assert.throws(() => checkAdaptive({ routing: 'on' }), /not implemented, it can not be on/)
  for (const mode of MODES) await assert.rejects(() => run(mode, { routing: 'on' }), /not implemented/)
})

test('observe without a recommender (nothing is implemented) journals nothing: it is not an activity', async () => {
  for (const mode of MODES) {
    const r = await run(mode, { routing: 'observe', context: 'observe' })
    try { assert.equal(r.journal.some(e => e.type.startsWith('recommendation.')), false) } finally { r.engine.close() }
  }
})

for (const mode of MODES) {
  test(`${mode}: off and observe are the same behaviour (same scenario, configuration, seed and clock): decisions, assignments, budget, memory and results do not move`, async () => {
    const off = await run(mode, { routing: 'off' })
    const none = await run(mode, undefined)
    const stop = lease()
    let on
    try { on = await run(mode, { routing: 'observe' }) } finally { stop() }
    try {
      const recs = on.journal.filter(e => e.type === 'recommendation.recorded')
      assert.ok(recs.length > 0, `${mode}: something was observed (the comparison is not empty)`)
      assert.equal(off.journal.some(e => e.type.startsWith('recommendation.')), false)
      const a = decisive(off.journal), b = decisive(on.journal)
      const at = a.findIndex((x, i) => x !== b[i])
      assert.equal(at === -1 && a.length === b.length, true, `${mode}: first difference at ${at}: ${a[at]} / ${b[at]}`)
      assert.equal(state(on), state(off))
      assert.deepEqual(decisive(none.journal), a, 'a mission without the parameter is a mission with everything off')
      // the decisions the existing mechanisms applied, as recorded by the engine, are the same
      // (the key of a command counts the physical journal, and is only there to be unique: it is left out)
      const decisions = r => r.journal.filter(e => e.type === 'efficiency.decision').map(e => JSON.stringify({ ...e.payload, source: { ...e.payload.source, key: undefined } }))
      assert.deepEqual(decisions(on), decisions(off))
      // what the recommendation says about itself: unapplied, in observe, a theoretical estimate at most
      assert.ok(recs.every(e => e.payload.applied === false && e.payload.mode === 'observe' && e.payload.estimate.kind === 'theoretical'))
      assert.equal(new Set(recs.map(e => e.payload.recommendation)).size, recs.length, 'one recommendation per source event')
      // the result observed is another event: no gain is measured
      const outcomes = on.journal.filter(e => e.type === 'recommendation.outcome')
      assert.ok(outcomes.length > 0)
      assert.ok(outcomes.every(e => e.payload.applied === false && e.payload.gain.kind === 'unmeasured' && ['accepted', 'refused'].includes(e.payload.observed.verdict)))
      assert.equal(new Set(outcomes.map(e => e.payload.recommendation)).size, outcomes.length, 'a recommendation has one result')
      // no call more, no token more
      assert.equal(on.metrics.activations, off.metrics.activations)
      assert.equal(on.metrics.weightedTokens, off.metrics.weightedTokens)
      // persistent and replayable
      assert.deepEqual(dump(replay(on.journal)), dump(on.engine.db))
    } finally { off.engine.close(); none.engine.close(); on?.engine.close() }
  })
}

test('a journal of format 1 never receives the events of the observation mode, whatever the parameter says', async () => {
  const stop = lease()
  try {
    const r = await simulate('hive', { seed: 3, shape: 'mixed', tasks: 6, params: { adaptive: { routing: 'observe' } } })
    try { assert.equal(r.journal.some(e => e.type.startsWith('recommendation.')), false) } finally { r.engine.close() }
  } finally { stop() }
})

test('a recommender can only read: it can not change the state, the database or the command, and its failure is a recommendation that says so', async () => {
  const stop = registerRecommender('routing', { on: ['task.leased'], recommend: ({ event, state, query }) => {
    event.payload.agent = 'someone-else'; state.tasks.length = 0
    try { query('DELETE FROM tasks') } catch { /* refused */ }
    query('SELECT 1')
    throw new Error('the recommender broke')
  } })
  const off = await run('hive', { routing: 'off' })
  let on
  try { on = await run('hive', { routing: 'observe' }) } finally { stop() }
  try {
    assert.deepEqual(decisive(on.journal), decisive(off.journal))
    assert.equal(state(on), state(off))
    const recs = on.journal.filter(e => e.type === 'recommendation.recorded')
    assert.ok(recs.length > 0 && recs.every(e => e.payload.recommended === null && /the recommender failed: the recommender broke/.test(e.payload.unavailable)))
  } finally { off.engine.close(); on.engine.close() }
})

test('no decision reads a recommendation: nothing outside the observation mode, the projection table and the report refers to its events', () => {
  const allowed = new Set(['core/adaptive.mjs', 'core/state.mjs', 'core/events.mjs', 'core/sequence.mjs'])
  const walk = dir => readdirSync(dir).flatMap(f => { const p = join(dir, f); return statSync(p).isDirectory() ? (f === 'node_modules' ? [] : walk(p)) : /\.mjs$/.test(f) ? [p] : [] })
  const seen = ['core', 'strategies', 'adapters', 'app', 'sim'].flatMap(walk).filter(f => /recommendation\.(recorded|outcome)/.test(readFileSync(f, 'utf8')))
  assert.deepEqual(seen.filter(f => !allowed.has(f)), [], 'only these files may name the events')
  for (const f of ['core/state.mjs']) assert.match(readFileSync(f, 'utf8'), /'recommendation\.recorded': \(\) => \{\}/, 'the projection of a recommendation is empty')
  const adaptive = readFileSync('core/adaptive.mjs', 'utf8')
  assert.equal(/from '\.\.\/(adapters|strategies)|backend|\.ask\(/.test(adaptive.replace(/^\/\/.*$/gm, '')), false, 'no call to a model, no provider or modality named')
})

test('a raw pass is not a proof: what is learned from is the admissible proofs, and the report keeps the two apart', () => {
  const op = (pass, trivial) => ({ type: 'operation.result', payload: { operation: 'check', outcome: 'completed', scope: 'embedded', result: { pass, code: pass ? 0 : 1, trivial, admissible: pass && !trivial } } })
  const events = [op(true, true), op(true, false), op(false, false), { type: 'operation.result', payload: { operation: 'check', outcome: 'refused', scope: 'embedded' } }]
  assert.equal(operationsOf(events).findings.passed, 2)
  assert.equal(operationsOf(events).findings.admissible, 1)
  assert.match(operationsOf(events).findings.note, /not a proof/)
  assert.equal(admissibleProofs(events).length, 1)
  assert.equal(readFileSync('core/adaptive.mjs', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\/\/.*$/gm, '').includes('.passed'), false, 'the observation mode never reads the raw count')
})

test('what is observed stays idempotent when a command is sent again', () => {
  const stop = lease()
  try {
    const s = setup({ mode: 'hive', agents: ['a'], tasks: [{}], params: { journalFormat: 2, adaptive: { routing: 'observe' } } })
    const lines = () => s.engine.events().filter(e => e.type.startsWith('recommendation.')).length
    const first = s.engine.execute({ key: 'again', type: 'task.lease', mission: 'm', author: 'engine', payload: { task: 't1', agent: 'a' } })
    assert.equal(first.ok, true)
    const n = lines()
    assert.ok(n >= 1)
    const second = s.engine.execute({ key: 'again', type: 'task.lease', mission: 'm', author: 'engine', payload: { task: 't1', agent: 'a' } })
    assert.equal(second.duplicate, true)
    assert.equal(lines(), n, 'sent again: no second recommendation')
    assert.deepEqual(dump(replay(s.engine.events())), dump(s.engine.db))
  } finally { stop() }
})
