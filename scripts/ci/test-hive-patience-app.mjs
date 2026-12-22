// Issue #37, checks of the patience through the REAL application path (app/mission.mjs: signal, runtime, journal, reopening).
// What is proved here: a pause or a stop reaches a mission that is waiting with nothing in flight (not only one that is calling a model); a pause keeps the mission and is never a
// structural closure; a stop ends as CANCELLED; a signal already triggered calls nothing; the reason of a suspension for inactivity survives closing the engine and reopening;
// and a resumed mission goes on with its tasks, activations and conversations as they were.
// Run: node --test scripts/ci/test-hive-patience-app.mjs
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { authorise } from './core/home.mjs'
import { open, describe } from '../../app/mission.mjs'
import { runMission } from './core/mission.mjs'
import { testClock, TEST_SLOT, SLOT_MS } from './core/clock.mjs'
import { PATIENCE } from '../../strategies/hive/index.mjs'
import { confined } from '../../adapters/sandbox.mjs'

/** The slot where the first epochs of the mission below find no agent receptive (issue #37): it waits for about two epochs before the first call. */
const WAITS = 2
const empty = { read: [], files: [], summary: 'done', lesson: '', blocked: '', tasks: [] }
function model() {
  const calls = { n: 0 }
  let delivered = 0
  const answer = ({ schema }) => {
    calls.n++
    if (schema.properties.verdict) return { read: [], verdict: 'pass', reasons: 'ok' }
    if (schema.properties.text) return { read: [], text: 'ok' }
    if (!schema.properties.files) return { read: [], tasks: [{ task: 'fix', title: 'fix sum', writeSet: ['sum.sh'], deps: [] }] }
    delivered++
    return { ...empty, files: [{ path: 'sum.sh', content: delivered === 1 ? 'echo $(( $1 * $2 ))\n' : 'echo $(( $1 + $2 ))\n' }] }
  }
  return { answer, calls }
}
const project = () => { const dir = mkdtempSync(join(tmpdir(), 'myrmind-pat-')); writeFileSync(join(dir, 'sum.sh'), 'echo $(( $1 - $2 ))\n'); authorise(dir); return dir }
const start = (dir, m, extra = {}) => runMission({ workspace: dir, mission: 'm1', mode: 'hive', objective: 'make sum.sh add', approval: 'never', accesses: [{ id: 'a', backend: 'fake', model: 'none', answer: m.answer }], ...extra })
const types = dir => open(dir).events().map(e => e.type)
const closedCause = dir => open(dir).events().filter(e => e.type === 'mission.closed').map(e => e.payload.cause ?? null)

/** Triggers the signal when the n-th epoch is evaluated: the mission is then waiting for its agents to be receptive, with nothing in flight. */
function abortAtEpoch(n, reason) {
  const controller = new AbortController()
  let seen = 0
  return { signal: controller.signal, controller, onEvent: e => { if (e.type === 'journal' && e.event === 'population.evaluated' && ++seen === n) controller.abort(reason) } }
}

test('a pause during a period of inactivity ends the wait at once, keeps the mission open and is not a structural closure', { skip: !confined(), timeout: 60000 }, async () => {
  const dir = project(); const m = model(); const a = abortAtEpoch(2, 'pause')
  const done = await start(dir, m, { clock: testClock({ slot: TEST_SLOT + WAITS }), signal: a.signal, onEvent: a.onEvent })
  assert.equal(done.status, 'PAUSED')
  assert.equal(done.cause, null)
  const t = types(dir)
  assert.ok(!t.includes('mission.closed'), 'a pause closes nothing')
  assert.equal(t.filter(x => x === 'population.evaluated').length, 2, 'no further epoch was evaluated after the pause')
  assert.equal(open(dir).view('m1').status ?? null, null)
  assert.ok(open(dir).view('m1').tasks.length >= 1, 'the plan made before the pause is kept')
})

test('a stop during a period of inactivity ends as CANCELLED, without cause, and nothing is called afterwards', { skip: !confined(), timeout: 60000 }, async () => {
  const dir = project(); const m = model(); const a = abortAtEpoch(2)
  const calls = () => m.calls.n
  const done = await start(dir, m, { clock: testClock({ slot: TEST_SLOT + WAITS }), signal: a.signal, onEvent: a.onEvent })
  assert.equal(done.status, 'CANCELLED')
  assert.deepEqual(closedCause(dir), [null])
  const after = calls()
  await new Promise(r => setTimeout(r, 200))
  assert.equal(calls(), after, 'no call after the stop')
  assert.equal(types(dir).filter(x => x === 'population.evaluated').length, 2)
})

test('a signal already triggered when the mission starts calls no model at all', { skip: !confined(), timeout: 60000 }, async () => {
  const dir = project(); const m = model()
  const controller = new AbortController(); controller.abort('pause')
  const done = await start(dir, m, { clock: testClock(), signal: controller.signal })
  assert.equal(done.status, 'PAUSED')
  assert.equal(m.calls.n, 0)
  const stopped = project(); const m2 = model()
  const c2 = new AbortController(); c2.abort()
  const done2 = await start(stopped, m2, { clock: testClock(), signal: c2.signal })
  assert.equal(done2.status, 'CANCELLED')
  assert.equal(m2.calls.n, 0)
})

test('a paused mission is resumed with its tasks and conversations, and goes on to its end', { skip: !confined(), timeout: 120000 }, async () => {
  const dir = project(); const m = model(); const a = abortAtEpoch(2, 'pause')
  const clock = testClock({ slot: TEST_SLOT + WAITS })
  const paused = await start(dir, m, { clock, signal: a.signal, onEvent: a.onEvent })
  assert.equal(paused.status, 'PAUSED')
  const before = open(dir).events().length
  const keep = open(dir).view('m1').tasks.map(t => [t.id, t.state])
  const resumed = await start(dir, m, { clock })
  assert.equal(resumed.status, 'SUCCESS')
  assert.deepEqual(open(dir).view('m1').tasks.map(t => t.id).slice(0, keep.length), keep.map(([id]) => id), 'the tasks of before are still there')
  assert.ok(open(dir).events().length > before)
  assert.equal(closedCause(dir).length, 1)
})

test('the reaction to a pause on the real clock, in a wait with nothing in flight, is a few seconds at most (the wait was one epoch, 30 s)', { skip: !confined(), timeout: 90000 }, async t => {
  const dir = project(); const m = model()
  const t0 = Date.now(), base = (TEST_SLOT + WAITS) * SLOT_MS
  const clock = { now: () => base + (Date.now() - t0) }
  const controller = new AbortController()
  let paused = 0
  const onEvent = e => { if (e.type === 'journal' && e.event === 'population.evaluated' && !paused) setTimeout(() => { paused = Date.now(); controller.abort('pause') }, 1500) }
  const done = await start(dir, m, { clock, signal: controller.signal, onEvent })
  const reaction = Date.now() - paused
  t.diagnostic(`reaction to the pause: ${reaction} ms`)
  assert.equal(done.status, 'PAUSED')
  assert.ok(paused > 0 && reaction < 3000, `reaction ${reaction} ms`)
  assert.ok(!types(dir).includes('mission.closed'))
})

test('suspension for inactivity: the reason is in the journal, survives closing and reopening, and the resumed mission keeps what it had', { skip: !confined(), timeout: 120000 }, async () => {
  const dir = project(); const m = model()
  const clock = testClock({ slot: TEST_SLOT + WAITS })
  const saved = PATIENCE.maxMs
  PATIENCE.maxMs = 10000 // shorter than an epoch: the first period of inactivity ends on the time bound
  let suspended
  try { suspended = await start(dir, m, { clock }) } finally { PATIENCE.maxMs = saved }
  assert.equal(suspended.status, 'SUSPENDED')
  assert.equal(suspended.cause, 'inactivity')
  assert.ok(suspended.suspended?.epochs >= 1 && suspended.suspended.residualRisk > 0, JSON.stringify(suspended.suspended))
  // The engine is closed (runMission closes it); reopened from the file, the reason and the state are there.
  const reopened = describe(dir, 'm1')
  assert.equal(reopened?.status, null)
  assert.equal(reopened?.suspended?.cause, 'inactivity')
  assert.deepEqual(reopened?.suspended, suspended.suspended)
  const kept = { tasks: reopened.tasks.map(t => [t.id, t.state]), events: open(dir).events().length, calls: m.calls.n }
  const resumed = await start(dir, m, { clock })
  assert.equal(resumed.status, 'SUCCESS')
  assert.equal(resumed.suspended, null, 'a resumed mission is no longer suspended')
  assert.deepEqual(resumed.tasks.slice(0, kept.tasks.length).map(t => t.id), kept.tasks.map(([id]) => id))
  assert.ok(open(dir).events().length > kept.events)
  assert.equal(closedCause(dir).length, 1, 'closed once, at the end')
})

test('a structural closure keeps its cause in what the application returns, as it does in the journal', { skip: !confined(), timeout: 60000 }, async () => {
  // The only agent decides, with a model, to rest while its task stays open: nothing is in flight, nothing is pending and nothing can act (a resting intent holds until a call ends).
  const dir = project()
  const answer = ({ schema }) => schema.properties.directives ? { read: [], directives: [{ op: 'rest' }] }
    : schema.properties.files ? { ...empty, files: [] } : { read: [], tasks: [{ task: 'fix', title: 'fix sum', writeSet: ['sum.sh'], deps: [] }] }
  const done = await runMission({ clock: testClock(), workspace: dir, mission: 'm1', mode: 'hive', cognition: { hive: 'always' }, objective: 'make sum.sh add', approval: 'never', accesses: [{ id: 'a', backend: 'fake', model: 'none', answer }] })
  assert.equal(done.cause, 'structural')
  assert.deepEqual(closedCause(dir), ['structural'])
  assert.equal(done.status, open(dir).view('m1').status)
})
