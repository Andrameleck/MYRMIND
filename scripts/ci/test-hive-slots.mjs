// Issue #35 / #37: CHARACTERISATION of how a HIVE mission of the tests ends according to the 30-second slot of the clock it starts in.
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

/** What the engine does today at these slots (observed on 2026-12-20, step of 1 ms, seed 0, the stand-in model below). */
const OBSERVED = [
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

test('characterisation: at predefined slots, a HIVE mission ends as recorded, and each slot gives the same events twice (a record of today, not a requirement)', { skip: !confined(), timeout: 240000 }, async () => {
  const runs = await Promise.all(OBSERVED.map(async o => [o, await at(o.offset), await at(o.offset)]))
  for (const [o, first, second] of runs) {
    assert.deepEqual(first, second, `slot +${o.offset}: not reproducible`)
    assert.equal(first.status, o.status, `slot +${o.offset} (${o.note})`)
    assert.equal(first.evaluations, o.evaluations, `slot +${o.offset}: evaluations`)
  }
  assert.ok(runs.some(([o]) => o.status !== 'SUCCESS') && runs.some(([o]) => o.status === 'SUCCESS'), 'the table keeps slots of both kinds, so that it characterises and does not flatter')
})

test('the fixed slot of the functional tests is one of the favourable ones of this table (declared, not hidden)', () => {
  const fixed = OBSERVED.find(o => o.offset === 0)
  assert.equal(fixed.status, 'SUCCESS')
  assert.match(fixed.note, /functional tests/)
})
