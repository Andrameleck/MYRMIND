// The experimental references (issue #1). They freeze what the organisations decide on seeded scenarios, so that the next changes (qualified observations,
// new events, observation mode) can be compared before and after. They guard nothing in normal use and need no real call.
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { CASES, caseId, generate, runCase, differences, load, engineStamp, coverageOf, altered, digest, project, FORMAT } from './core/references.mjs'

const reference = load()

/** A readable message for the first differences found. */
const report = list => list.slice(0, 3).map(d => `${d.id}: ${d.what ?? `decision #${d.index} expected ${JSON.stringify(d.expected)}, got ${JSON.stringify(d.actual)} (decisions: ${d.counts?.join(' → ')})`}`).join('\n')

test('the reference covers the four organisations, each with several scenarios and seeds, and records what produced it', () => {
  assert.equal(reference.format, FORMAT)
  assert.deepEqual(reference.runs.map(r => r.id), CASES.map(caseId), 'the cases of the file are those of the code')
  for (const mode of ['agent', 'subagents', 'squad', 'hive']) assert.ok(reference.runs.filter(r => r.mode === mode).length >= 6, `${mode}: at least six cases`)
  assert.ok(new Set(reference.runs.filter(r => r.mode === 'squad').map(r => r.shape)).size >= 4, 'TEAM: several shapes of problem')
  assert.ok(reference.engine.extensionVersion && reference.engine.schemaVersion && reference.engine.simulatorDefaults, 'engine version, schema and simulator parameters are recorded')
  assert.ok(reference.runs.every(r => Number.isInteger(r.seed) && r.shape && r.digest.length === 16), 'seed, scenario and digest of every case are recorded')
})

test('the current engine makes exactly the decisions of the reference, on every case', async () => {
  const fresh = await generate()
  const found = differences(reference.runs, fresh)
  assert.equal(found.length, 0, `decisions moved (if intended, explain it and run scripts/update-references.mjs):\n${report(found)}`)
})

test('TEAM: the reference holds what the next issues can move: assignments that change after refusals, and the observations behind them', () => {
  const team = reference.runs.filter(r => r.mode === 'squad')
  let reassigned = 0
  let observations = 0
  let failed = 0
  for (const run of team) {
    const holder = new Map()
    for (const [type, p] of run.decisions) {
      if (type === 'task.assigned') { if (holder.has(p.task) && holder.get(p.task) !== p.agent) reassigned++; holder.set(p.task, p.agent) }
      if (type === 'competency.observed') { observations++; if (!p.ok) failed++ }
    }
  }
  assert.ok(reassigned >= 5, `a task changes hands after a refusal in several cases (${reassigned})`)
  assert.ok(observations >= 50 && failed >= 10, `observations of successes and of failures are present (${observations}, ${failed})`)
})

test('the run is reproducible: same case, same decisions, with no real clock and no randomness outside the seed', async () => {
  const pick = [CASES.find(c => c.mode === 'squad' && c.shape === 'interdisciplinary'), CASES.find(c => c.mode === 'hive'), CASES.find(c => c.mode === 'subagents')]
  const realNow = Date.now
  const realRandom = Math.random
  // A run that read the wall clock or drew a random number would fail here, whatever the load of the machine.
  Date.now = () => { throw new Error('the wall clock was read') }
  Math.random = () => { throw new Error('Math.random was used') }
  let one
  let two
  try { one = await generate(pick); two = await generate(pick) } finally { Date.now = realNow; Math.random = realRandom }
  assert.deepEqual(one, two)
  assert.deepEqual(differences(reference.runs.filter(r => pick.some(c => caseId(c) === r.id)), one), [])
})

test('the references use the scripted answers only: no real model, no real access', () => {
  assert.equal(engineStamp().simulatorDefaults.model, 'scripted')
})

test('a modification of an assignment is detected, and said precisely', async () => {
  // 1. The reference itself, altered: two members swap a task.
  const tampered = structuredClone(reference.runs)
  const run = tampered.find(r => r.mode === 'squad' && r.decisions.some(([t]) => t === 'task.assigned'))
  const at = run.decisions.findIndex(([t]) => t === 'task.assigned')
  const original = run.decisions[at][1].agent
  run.decisions[at][1].agent = original === 'member-1' ? 'member-2' : 'member-1'
  run.digest = digest(run.decisions) // a consistent alternative reference (digest recomputed), to check that the first differing decision is located
  const swapped = differences(tampered, reference.runs)
  assert.equal(swapped.length, 1)
  assert.equal(swapped[0].id, run.id)
  assert.equal(swapped[0].index, at, 'the first differing decision is the altered one')
  // 2. The engine fed differently (more failures in the scripted world): observations and assignments move, and the comparison sees it.
  const squad = CASES.filter(c => c.mode === 'squad').slice(0, 4)
  const harsher = []
  for (const c of squad) harsher.push(await runCase(c, { a: 0.2 }))
  const moved = differences(reference.runs.filter(r => squad.some(c => caseId(c) === r.id)), harsher)
  assert.ok(moved.length >= 1, 'a change of what the engine observes changes the decisions, and is reported')
  assert.ok(moved.every(d => d.id && (d.what || d.index >= 0)))
})

test('a case missing from, or added to, the reference is reported rather than ignored', () => {
  const some = reference.runs.slice(0, 3)
  assert.equal(differences(some, some.slice(1)).length, 1)
  assert.equal(differences(some.slice(1), some).length, 1)
})

test('the join of a delegation batch is captured (batch.joined): what was delivered and what the check of the whole found', () => {
  const joins = reference.runs.filter(r => r.mode === 'subagents').flatMap(r => r.decisions.filter(([t]) => t === 'batch.joined'))
  assert.ok(joins.length >= 6, `batch.joined appears in the delegation cases (${joins.length})`)
  assert.ok(joins.every(([, p]) => /^batch-\d+$/.test(p.batch) && Array.isArray(p.delivered) && Array.isArray(p.problems)), 'each join records its batch, what was delivered, and the problems found')
  assert.ok(reference.runs.filter(r => r.mode === 'subagents').every(r => r.decisions.some(([t]) => t === 'batch.joined')), 'every delegation case ends with at least one join')
  // The projection itself, on a hand-made event: the keys of the join are read, nothing else.
  const [[type, picked]] = project([{ type: 'batch.joined', payload: { batch: 'batch-9', checks: { delivered: ['t1'], problems: ['x'], integration: 'act-1' }, extra: 1 } }])
  assert.deepEqual([type, picked], ['batch.joined', { batch: 'batch-9', delivered: ['t1'], problems: ['x'] }])
})

test('every stored digest is the digest of the decisions stored beside it, and an edited reference is refused even when its digest is left alone', () => {
  assert.deepEqual(altered(reference.runs), [], 'no case of the file is altered')
  const edited = structuredClone(reference.runs)
  const victim = edited.find(r => r.mode === 'squad')
  const at = victim.decisions.findIndex(([t]) => t === 'task.assigned')
  victim.decisions[at][1].agent = 'member-9' // the decisions change, the digest is left as it was
  assert.deepEqual(altered(edited), [victim.id])
  const found = differences(edited, reference.runs)
  assert.equal(found.length, 1)
  assert.equal(found[0].id, victim.id)
  assert.match(found[0].what, /altered/)
  // The other way round: a digest edited by hand over untouched decisions is refused too.
  const forged = structuredClone(reference.runs)
  forged[0].digest = '0000000000000000'
  assert.deepEqual(altered(forged), [forged[0].id])
})

test('the engine of a case is closed after the run, on success and on error', async () => {
  const c = CASES[0]
  let closed = 0
  const spy = real => ({ ...real, engine: { close: () => { closed++; real.engine.close() } } })
  const real = await import('../../sim/run.mjs')
  // Success: closed once.
  const ok = await runCase(c, {}, { simulateFn: async (...args) => spy(await real.simulate(...args)) })
  assert.equal(ok.id, caseId(c))
  assert.equal(closed, 1)
  // Error after the run (the journal can not be projected): closed once, and the error is not hidden.
  closed = 0
  await assert.rejects(runCase(c, {}, { simulateFn: async (...args) => ({ ...spy(await real.simulate(...args)), journal: null }) }), /filter|null|undefined/)
  assert.equal(closed, 1)
  // Error inside the simulator (an unknown shape of problem): the original error comes out, whatever happens to the engine.
  await assert.rejects(runCase({ ...c, shape: 'no-such-shape' }), /unknown shape: no-such-shape/)
})

test('what the scenarios do not cover is recorded and stays truthful: no loop.decided, no routing.decided, and no stalled or quarantined task', () => {
  assert.deepEqual(reference.coverage, coverageOf(reference.runs), 'the coverage of the file is that of its cases')
  for (const type of ['loop.decided', 'routing.decided', 'task.stalled', 'task.quarantined']) assert.ok(reference.coverage.notCovered.includes(type), `${type}: not covered`)
  const doc = readFileSync(new URL('../../docs/references-experimentales.md', import.meta.url), 'utf8')
  for (const type of reference.coverage.notCovered) assert.ok(doc.includes(type), `docs/references-experimentales.md says that ${type} is not covered`)
})
