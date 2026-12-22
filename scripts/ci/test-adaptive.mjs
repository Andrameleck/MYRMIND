// Issue #8: the observation mode of the ADAPTIVE mechanisms (off / observe / on), in the four organisations.
// Run: node --test scripts/ci/test-adaptive.mjs
import './core/isolate.mjs'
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
  assert.deepEqual(Object.entries(MECHANISMS).filter(([, m]) => m.implemented).map(([k]) => k), ['context', 'selection', 'differential'], 'implemented: the order of the blocks (issue #28), the selection of the code by the need of the action (issue #29) and the differential transmission (issue #30)')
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

// ---------------------------------------------------------------------------------------------------------------------------
// Review of the first version: the isolation of a recommender, and the identity of the commands.

const pragma = engine => Number(engine.db.prepare('PRAGMA query_only').get().query_only)

test('isolation: every way a recommender can try to write, keep a reference, or outlive its call fails or changes nothing, and the mission goes on exactly as without it', async () => {
  const attempts = [
    "INSERT INTO tasks (mission) VALUES ('x')", "DELETE FROM tasks", "UPDATE tasks SET state = 'done'", "DROP TABLE tasks", "PRAGMA query_only = 0", "PRAGMA writable_schema = 1",
    "WITH t AS (SELECT 1) DELETE FROM tasks", "SELECT 1; DELETE FROM tasks", "  delete from events", "REPLACE INTO events (seq) VALUES (1)", "ATTACH DATABASE ':memory:' AS other"]
  const outcome = { refused: 0, seenReadOnly: [], kept: null, later: null }
  const stop = registerRecommender('routing', { on: ['task.leased'], recommend: ({ event, state, query }) => {
    for (const sql of attempts) { try { query(sql); } catch { outcome.refused++ } }
    outcome.seenReadOnly.push(Number(query('SELECT query_only AS q FROM pragma_query_only')[0].q))
    outcome.kept = { event, state, query }                       // keeps everything it was given, to use it after the call
    return { subject: { task: event.payload.task }, recommended: event, basis: state.tasks }   // and returns what it was given
  } })
  const off = await run('hive', { routing: 'off' })
  let on
  try { on = await run('hive', { routing: 'observe' }) } finally { stop() }
  try {
    assert.equal(outcome.refused, attempts.length * on.journal.filter(e => e.type === 'recommendation.recorded').length, 'every attempt was refused, each time')
    assert.ok(outcome.seenReadOnly.length > 0 && outcome.seenReadOnly.every(q => q === 1), 'SQLite itself is read-only during the call')
    assert.equal(pragma(on.engine), 0, 'and the connection is back as it was after it')
    assert.deepEqual(decisive(on.journal), decisive(off.journal))
    assert.equal(state(on), state(off))
    // the database holds exactly what it holds without a recommender, apart from the events that describe
    const rows = (r, table) => r.engine.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n
    for (const t of ['tasks', 'agents', 'claims', 'observations', 'messages']) assert.equal(rows(on, t), rows(off, t), t)
    // after the call: the function it kept reads nothing; what it kept is a copy, whatever it does to it
    assert.throws(() => outcome.kept.query('SELECT 1'), /only reads while it is called/)
    const before = JSON.stringify(on.journal.filter(e => e.type === 'recommendation.recorded'))
    outcome.kept.event.payload.task = 'changed'; outcome.kept.state.tasks.length = 0
    assert.equal(JSON.stringify(on.journal.filter(e => e.type === 'recommendation.recorded')), before, 'the journal does not share anything with the recommender')
    assert.equal(on.engine.view(on.mission).tasks.length > 0, true, 'nor does the state')
    assert.deepEqual(dump(replay(on.journal)), dump(on.engine.db))
  } finally { off.engine.close(); on.engine.close() }
})

test('isolation: an asynchronous or throwing recommender records that it gave no answer, puts the connection back, and leaves the command as it was', async () => {
  for (const make of [() => async () => ({ recommended: 1 }), () => () => { throw new Error('nope') }]) {
    const stop = registerRecommender('routing', { on: ['task.leased'], recommend: make() })
    const off = await run('subagents', { routing: 'off' })
    let on
    try { on = await run('subagents', { routing: 'observe' }) } finally { stop() }
    try {
      const recs = on.journal.filter(e => e.type === 'recommendation.recorded')
      assert.ok(recs.length > 0 && recs.every(e => e.payload.recommended === null && typeof e.payload.unavailable === 'string'))
      assert.equal(pragma(on.engine), 0)
      assert.deepEqual(decisive(on.journal), decisive(off.journal))
    } finally { off.engine.close(); on.engine.close() }
  }
})

test('identity of the commands: the key of a command counts the physical journal, so it differs between off and observe, and nothing depends on that', async () => {
  const stem = key => key.replace(/:\d+$/, '')
  const off = await run('hive', { routing: 'off' })
  const stop = lease()
  let on, again
  try { on = await run('hive', { routing: 'observe' }); again = await run('hive', { routing: 'observe' }) } finally { stop() }
  try {
    const keys = r => [...new Set(r.journal.map(e => e.commandKey))]
    // 1. the same commands, in the same order, with the same kind of key: only the position inside the longer journal differs
    assert.deepEqual(keys(on).map(stem), keys(off).map(stem), 'the same sequence of commands')
    assert.notDeepEqual(keys(on), keys(off), 'and the positions are not the same (this is what the equivalence test leaves out)')
    // 2. a key stays unique in a journal, and an event keeps its own, derived from it
    for (const r of [off, on]) { assert.equal(keys(r).length, new Set(keys(r)).size); assert.equal(r.journal.length, new Set(r.journal.map(e => e.idempotencyKey)).size) }
    // 3. determinism: the same configuration gives the same keys, so a replayed or resumed run asks for the same ones
    assert.deepEqual(r2k(on), r2k(again))
    // 4. every reference to a key (a decision's source, a recommendation's source and id) points to an event of the same journal
    const have = new Set(on.journal.map(e => e.idempotencyKey))
    for (const e of on.journal.filter(e => e.type === 'efficiency.decision' || e.type === 'recommendation.recorded')) assert.ok(have.has(e.payload.source.key), `${e.type} points to ${e.payload.source.key}`)
    // 5. correlation and cause do not use the key
    assert.ok(on.journal.every(e => !e.correlation && !e.causedBy || (e.correlation !== e.commandKey && e.causedBy !== e.commandKey)))
    // 6. the replay of a journal keeps every key and gives the same state
    assert.deepEqual(dump(replay(on.journal)), dump(on.engine.db))
  } finally { off.engine.close(); on.engine.close(); again.engine.close() }
  function r2k(r) { return r.journal.map(e => [e.commandKey, e.idempotencyKey]) }
})

test('identity of the commands: no decision reads a key; only the engine uses it, to refuse to do a command twice', () => {
  const walk = dir => readdirSync(dir).flatMap(f => { const p = join(dir, f); return statSync(p).isDirectory() ? (f === 'node_modules' ? [] : walk(p)) : /\.mjs$/.test(f) ? [p] : [] })
  const readers = ['core', 'strategies', 'adapters', 'app', 'sim'].flatMap(walk).filter(f => /commandKey|idempotencyKey|command_key/.test(readFileSync(f, 'utf8')))
  // the engine (deduplication), the schema and its read/write, and the derivation of a decision source from the key of an old journal
  assert.deepEqual(readers.sort(), ['core/db.mjs', 'core/engine.mjs', 'core/events.mjs', 'core/state.mjs'])
})

test('identity of the commands: interrupted between deciding and writing, a command stores nothing; sent again, it stores the event and its recommendation once; sent a third time, a duplicate', () => {
  const stop = lease()
  try {
    let armed = true
    const s = setup({ mode: 'hive', agents: ['a'], tasks: [{}], params: { journalFormat: 2, adaptive: { routing: 'observe' } }, hooks: { beforeCommit: c => { if (armed && c.key === 'lease-1') { armed = false; throw new Error('interrupted') } } } })
    const send = () => s.engine.execute({ key: 'lease-1', type: 'task.lease', mission: 'm', author: 'engine', payload: { task: 't1', agent: 'a' } })
    const before = s.engine.events().length
    assert.throws(send, /interrupted/)
    assert.equal(s.engine.events().length, before, 'nothing of it is kept, nor of the recommendation')
    assert.equal(send().ok, true)
    const stored = s.engine.events().slice(before)
    assert.equal(stored.filter(e => e.type === 'task.leased').length, 1)
    assert.equal(stored.filter(e => e.type === 'recommendation.recorded').length, 1)
    assert.equal(send().duplicate, true)
    assert.equal(s.engine.events().length, before + stored.length)
  } finally { stop() }
})
