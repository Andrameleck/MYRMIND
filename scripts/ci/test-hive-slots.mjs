// Issue #35 / #37 (history kept, requirement added): CHARACTERISATION of how a HIVE mission of the tests ends according to the 30-second slot of the clock it starts in.
//
// This is not a specification. Two of the slots below end BLOCKED or FAILED: that is a known weakness of HIVE's liveness (issue #37), not a behaviour anyone wants, and no rate of
// success is an invariant of the engine. The test records what the engine does TODAY at four predefined slots (two where the mission ends well, two where it does not), checks that each
// result is reproducible (the same slot, twice, gives the same events), and that the functional tests do not rely on luck: they use a fixed slot (core/clock.mjs), which is one of the
// favourable ones. Whoever repairs the liveness (issue #37) updates the table; a table that no longer matches is a signal to read, not a regression by itself.
// The slots are offsets from TEST_SLOT. Each unfavourable mission waits about 40 s (the runtime's idle waits): the missions run side by side.
// Run: node --test scripts/ci/test-hive-slots.mjs
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { authorise } from './core/home.mjs'
import { open } from '../../app/mission.mjs'
import { runMission } from './core/mission.mjs'
import { testClock, TEST_SLOT } from './core/clock.mjs'
import { confined } from '../../adapters/sandbox.mjs'

/** HISTORICAL record, kept as it was: what the engine did at these slots BEFORE the patience of the runtime was sized on epochs (observed on 2026-12-20, step of 1 ms, seed 0, the stand-in model below). */
const HISTORICAL = [
  { offset: 0, status: 'SUCCESS', evaluations: 4, note: 'favourable: the slot of the functional tests' },
  { offset: 4, status: 'SUCCESS', evaluations: 4, note: 'favourable' },
  { offset: 1, status: 'BLOCKED', evaluations: 3, note: 'unfavourable: no agent was receptive, the runtime stopped waiting (issue #37)' },
  { offset: 2, status: 'FAILED', evaluations: 1, note: 'unfavourable: no agent was receptive at the start, the mission was closed (issue #37)' },
]

const empty = { read: [], files: [], summary: 'done', lesson: '', blocked: '', tasks: [] }
const model = () => { let delivered = 0
  return ({ schema }) => {
    if (schema.properties.verdict) return { read: [], verdict: 'pass', reasons: 'ok' }
    if (schema.properties.text) return { read: [], text: 'ok' }
    if (!schema.properties.files) return { read: [], tasks: [{ task: 'fix', title: 'fix sum', writeSet: ['sum.sh'], deps: [] }] }
    delivered++
    return { ...empty, files: [{ path: 'sum.sh', content: delivered === 1 ? 'echo $(( $1 * $2 ))\n' : 'echo $(( $1 + $2 ))\n' }] }
  } }
async function at(offset) {
  const dir = mkdtempSync(join(tmpdir(), 'myrmind-slot-')); writeFileSync(join(dir, 'sum.sh'), 'echo $(( $1 - $2 ))\n'); authorise(dir)
  const done = await runMission({ clock: testClock({ slot: TEST_SLOT + offset }), workspace: dir, mode: 'hive', objective: 'make sum.sh add', accesses: [{ id: 'a', backend: 'fake', model: 'none', answer: model() }] })
  const events = open(dir).events()
  return { status: done.status, types: events.map(e => e.type), evaluations: events.filter(e => e.type === 'population.evaluated').length }
}

/** Since the patience is sized on epochs (issue #37): the same four slots, and a sweep of consecutive slots. The historical table above is not rewritten; this one is the requirement. */
const CORRECTED = [
  { offset: 0, status: 'SUCCESS', evaluations: 4 },
  { offset: 4, status: 'SUCCESS', evaluations: 4 },
  { offset: 1, status: 'SUCCESS', evaluations: 5, was: 'BLOCKED' },
  { offset: 2, status: 'SUCCESS', evaluations: 6, was: 'FAILED' },
]
const SWEEP = 30

test('HISTORICAL characterisation (before the correction of issue #37), as recorded: the table is kept, its two unfavourable slots are what the correction repairs', () => {
  assert.deepEqual(HISTORICAL.map(o => [o.offset, o.status]), [[0, 'SUCCESS'], [4, 'SUCCESS'], [1, 'BLOCKED'], [2, 'FAILED']])
  for (const c of CORRECTED.filter(c => c.was)) assert.equal(HISTORICAL.find(o => o.offset === c.offset).status, c.was)
})

test('at the same slots a HIVE mission now ends in success, with the same events twice (requirement, not luck: the wait covers the occasions to act)', { skip: !confined(), timeout: 240000 }, async () => {
  const runs = await Promise.all(CORRECTED.map(async o => [o, await at(o.offset), await at(o.offset)]))
  for (const [o, first, second] of runs) {
    assert.deepEqual(first, second, `slot +${o.offset}: not reproducible`)
    assert.equal(first.status, o.status, `slot +${o.offset}`)
    assert.equal(first.evaluations, o.evaluations, `slot +${o.offset}: evaluations`)
  }
})

test(`non-regression: ${SWEEP} consecutive slots all end in success (before: about half of them did not)`, { skip: !confined(), timeout: 480000 }, async () => {
  const ended = []
  for (let offset = 0; offset < SWEEP; offset++) ended.push([offset, (await at(offset)).status])
  assert.deepEqual(ended.filter(([, status]) => status !== 'SUCCESS'), [])
})

test('the fixed slot of the functional tests is one of the favourable ones of the historical table (declared, not hidden)', () => {
  const fixed = HISTORICAL.find(o => o.offset === 0)
  assert.equal(fixed.status, 'SUCCESS')
  assert.match(fixed.note, /functional tests/)
})
