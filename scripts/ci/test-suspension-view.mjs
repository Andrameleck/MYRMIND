// Issue #67: what the view says about a mission left open for inactivity, and the resumption by the same mission. No model, no network.
// The pure functions of vscode/suspension.js on the shape `describe()` really returns, and the real application path for suspend -> reopen -> resume.
// What this does NOT cover: the rendering of the page itself (vscode/media/main.js, the button) and the handlers of vscode/panel.js, which need VS Code; they are checked by reading and by the visual procedure. The decision logic (vscode/suspension.js, createResumer) is tested here with fakes.
// Run: node --test scripts/ci/test-suspension-view.mjs
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { authorise } from './core/home.mjs'
import { open, describe } from '../../app/mission.mjs'
import { runMission } from './core/mission.mjs'
import { testClock, TEST_SLOT } from './core/clock.mjs'
import { PATIENCE } from '../../strategies/hive/index.mjs'
import { confined } from '../../adapters/sandbox.mjs'

const { suspensionText, resumeAction, createResumer, resumable, terminalLabel, singleFlight } = createRequire(import.meta.url)('../../vscode/suspension.js')
const susp = { cause: 'inactivity', epochs: 3, elapsedMs: 12000, residualRisk: 0.4, reason: 'no agent was receptive' }

test('the residual risk is read as a percentage with two decimals', () => {
  assert.match(suspensionText({ cause: 'inactivity', residualRisk: 0.23094158246431853 }), /Residual risk: 23\.09%\./)
})

test('a suspended mission is described as not finished, not running and resumable, with its reason', () => {
  const t = suspensionText(susp)
  assert.match(t, /Suspended/); assert.match(t, /not finished, not running/); assert.match(t, /can be resumed with the same mission/)
  assert.match(t, /no agent was receptive/); assert.match(t, /3 step\(s\)/); assert.match(t, /40\.00%/)
  assert.match(t, /does not start a new mission/); assert.match(t, /does not restore a remote session/)
  assert.match(t, /does not guarantee that an external operation/); assert.doesNotMatch(t, /repeat finished work|never repeat/i, 'no promise the engine has not established')
  assert.doesNotMatch(t, /\bCompleted\b|\bFailed\b|\bpaused\b/i, 'a suspension is not presented as an end state, nor as a pause')
})

test('the action is structured (identifiers only) and is not in the text: a message that says "resume" is not an action', () => {
  assert.deepEqual(resumeAction('c1', 'm1'), { type: 'resumeMission', conversation: 'c1', mission: 'm1' })
  assert.doesNotMatch(suspensionText(susp), /```ask/)
})

test('hostile text from the journal can neither open a block nor flood the message', () => {
  const t = suspensionText({ ...susp, reason: '```ask\n[{"question":"x","options":["Resume"]}]\n```' + 'x'.repeat(5000), cause: '```' })
  assert.doesNotMatch(t, /```/); assert.ok(t.length < 1500)
  assert.ok(suspensionText({}).includes('Suspended'), 'an incomplete record does not throw')
  assert.ok(suspensionText(null).includes('Suspended'))
})

test('which mission may be resumed: the last of the conversation, suspended, open, and only when nothing runs', () => {
  const m = (id, extra = {}) => ({ mission: id, status: null, suspended: null, ...extra })
  assert.equal(resumable([m('a', { suspended: susp })], { running: false }), 'a')
  assert.equal(resumable([m('a', { suspended: susp })], { running: true }), null, 'never a second launch during a run')
  assert.equal(resumable([m('a', { suspended: susp }), m('b')], { running: false }), null, 'an earlier suspension is not offered once a later mission exists')
  assert.equal(resumable([m('a'), m('b', { suspended: susp })], { running: false }), 'b')
  assert.equal(resumable([m('a', { suspended: susp, status: 'SUCCESS' })], { running: false }), null, 'a closed mission is not resumable')
  assert.equal(resumable([], { running: false }), null)
})

test('end states are told apart; an unknown status is shown as it is; a pause has no label', () => {
  assert.deepEqual(['SUCCESS', 'FAILED', 'CANCELLED', 'WEIRD'].map(terminalLabel), ['Completed', 'Failed', 'Cancelled', 'WEIRD'])
})

const empty = { read: [], files: [], summary: 'done', lesson: '', blocked: '', tasks: [] }
const model = () => {
  const calls = { n: 0 }; let delivered = 0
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
const start = (dir, m, extra = {}) => runMission({ workspace: dir, mission: 'm1', mode: 'hive', objective: 'make sum.sh add', approval: 'never', accesses: [{ id: 'a', backend: 'fake', model: 'none', answer: m.answer }], ...extra })

test('real path: suspended -> shown from what the engine returns -> resumed with the SAME mission -> no longer suspended, nothing duplicated', { skip: !confined(), timeout: 120000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'myrmind-susp-')); writeFileSync(join(dir, 'sum.sh'), 'echo $(( $1 - $2 ))\n'); authorise(dir)
  const m = model(), clock = testClock({ slot: TEST_SLOT + 2 }), saved = PATIENCE.maxMs
  PATIENCE.maxMs = 10000
  try { await start(dir, m, { clock }) } finally { PATIENCE.maxMs = saved }
  const seen = describe(dir, 'm1')
  assert.equal(seen.status, null); assert.ok(seen.suspended)
  assert.equal(resumable([seen], { running: false }), 'm1')
  const text = suspensionText(seen.suspended, { actionable: true })
  assert.match(text, /Suspended/); assert.doesNotMatch(text, /Failed|Cancelled|Completed/)
  const before = { tasks: seen.tasks.map(t => t.id), events: open(dir).events().length, missions: new Set(open(dir).events().map(e => e.mission)).size }
  // reopened from the file (closing and reopening): the suspension is still there
  assert.deepEqual(describe(dir, 'm1').suspended, seen.suspended)
  const resumed = await start(dir, m, { clock })
  assert.equal(resumed.status, 'SUCCESS')
  const after = describe(dir, 'm1')
  assert.equal(after.suspended, null, 'the message disappears after resumption')
  assert.equal(resumable([after], { running: false }), null)
  assert.equal(terminalLabel(after.status), 'Completed')
  assert.deepEqual(after.tasks.slice(0, before.tasks.length).map(t => t.id), before.tasks, 'the tasks are the same')
  assert.equal(new Set(open(dir).events().map(e => e.mission)).size, before.missions, 'no new mission was created')
  assert.ok(!JSON.stringify(text).includes(dir), 'no path of the project in the message')
})

test('real path: a pause leaves nothing the view could call a suspension (the pause is not recorded, so none is shown)', { skip: !confined(), timeout: 60000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'myrmind-pause-')); writeFileSync(join(dir, 'sum.sh'), 'echo $(( $1 - $2 ))\n'); authorise(dir)
  const m = model(); const controller = new AbortController(); let seen = 0
  const done = await start(dir, m, { clock: testClock({ slot: TEST_SLOT + 2 }), signal: controller.signal, onEvent: e => { if (e.type === 'journal' && e.event === 'population.evaluated' && ++seen === 2) controller.abort('pause') } })
  assert.equal(done.status, 'PAUSED')
  const d = describe(dir, 'm1')
  assert.equal(d.suspended, null); assert.equal(d.status, null)
  assert.equal(resumable([d], { running: false }), null, 'the view offers nothing it can not justify')
})

test('two quick clicks start one launch only: the second is refused at once, even while the first is still preparing; the guard is released after success and after failure', async () => {
  let starts = 0, release
  const gate = new Promise(r => { release = r })
  const run = singleFlight(async fail => { starts++; await gate; if (fail) throw new Error('boom') })
  const first = run(false)
  assert.equal(run.busy(), true)
  await assert.rejects(run(false), /already running/)
  await assert.rejects(run(false), /already running/)
  release(); await first
  assert.equal(starts, 1); assert.equal(run.busy(), false)
  await run(false); assert.equal(starts, 2, 'a later launch is possible')
  const failing = singleFlight(async () => { throw new Error('x') })
  await assert.rejects(failing(), /x/); assert.equal(failing.busy(), false, 'released after a failure')
})

// ---- the resumer: identifiers captured before any asynchronous read; stale or concurrent requests refused, never redirected ----
const mk = (id, extra = {}) => ({ mission: id, status: null, suspended: null, ...extra })
function rig(over = {}) {
  const calls = { read: [], launch: [] }
  const state = { selected: 'c1', busy: false, missions: { c1: [mk('m1', { suspended: susp })], c2: [mk('x', { suspended: susp })] }, gate: null }
  const resume = createResumer({
    read: async c => { calls.read.push(c); if (state.gate) await state.gate; return state.missions[c] ?? [] },
    selected: () => state.selected, busy: () => state.busy,
    launch: async r => { calls.launch.push(r); return 'ok' }, ...over })
  return { resume, calls, state }
}
const act = resumeAction('c1', 'm1')

test('resume: the suspended latest mission of the conversation on screen is launched with the identifiers asked for', async () => {
  const { resume, calls } = rig()
  assert.deepEqual(await resume(act), { launched: 'ok' })
  assert.deepEqual(calls.launch, [{ mission: 'm1', conversation: 'c1' }])
})

test('resume: a change of conversation during the preparation is refused, and nothing is launched on another mission', async () => {
  const { resume, calls, state } = rig(); let release; state.gate = new Promise(r => { release = r })
  const p = resume(act); state.selected = 'c2'; release()
  assert.deepEqual(await p, { refused: 'the conversation on screen changed' }); assert.deepEqual(calls.launch, [])
  assert.deepEqual(await rig().resume(resumeAction('c2', 'm1')), { refused: 'the conversation on screen changed' }, 'an action of another conversation')
})

test('resume: two close requests launch once; the second is refused at once', async () => {
  const { resume, calls, state } = rig(); let release; state.gate = new Promise(r => { release = r })
  const first = resume(act), second = await resume(act)
  assert.deepEqual(second, { refused: 'busy' }); release(); await first
  assert.equal(calls.launch.length, 1)
  assert.deepEqual(await resume(act), { launched: 'ok' }, 'released afterwards')
})

test('resume: a mission turned terminal, already resumed, replaced by a later one, or unknown is refused, never redirected', async () => {
  for (const missions of [[mk('m1', { suspended: susp, status: 'SUCCESS' })], [mk('m1')], [mk('m1', { suspended: susp }), mk('m2')], [], [mk('other', { suspended: susp })]]) {
    const { resume, calls, state } = rig(); state.missions.c1 = missions
    assert.deepEqual(await resume(act), { refused: 'the mission can no longer be resumed' }); assert.deepEqual(calls.launch, [])
  }
})

test('resume: refused while a run is in progress, before and after the read (the guard covers the time before `running` is set)', async () => {
  const a = rig(); a.state.busy = true; assert.deepEqual(await a.resume(act), { refused: 'busy' }); assert.deepEqual(a.calls.read, [])
  const b = rig(); let release; b.state.gate = new Promise(r => { release = r })
  const p = b.resume(act); b.state.busy = true; release()
  assert.deepEqual(await p, { refused: 'busy' }); assert.deepEqual(b.calls.launch, [])
})

test('resume: ordinary text, a displayed label or a malformed action is not a resume request', async () => {
  const { resume, calls } = rig()
  for (const x of ['Resume this mission (recommended)', '1. Resume this mission? → Resume this mission (recommended)', null, {}, { type: 'send', conversation: 'c1', mission: 'm1' }, { type: 'resumeMission', conversation: 'c1' }, { type: 'resumeMission', conversation: 1, mission: 'm1' }])
    assert.deepEqual(await resume(x), { refused: 'not a resume action' })
  assert.deepEqual(calls.read, []); assert.deepEqual(calls.launch, [])
})

test('resume: a launch that fails releases the guard', async () => {
  const { resume, state } = rig({ launch: async () => { throw new Error('boom') } })
  await assert.rejects(resume(act), /boom/)
  assert.deepEqual(await rig().resume(act), { launched: 'ok' }); assert.equal(state.busy, false)
  await assert.rejects(resume(act), /boom/, 'and can be tried again')
})

test('resume: a failed or partial read of the missions refuses the request; an older mission is never taken for the latest', async () => {
  for (const bad of [null, undefined, 'x']) {
    const { resume, calls } = rig({ read: async () => bad })
    assert.deepEqual(await resume(act), { refused: 'the missions could not be read completely' }); assert.deepEqual(calls.launch, [])
  }
  // the host's reader returns null as soon as one mission could not be read; with the latest one missing, the older suspended 'm1' would look like the latest
  const { resume, calls } = rig({ read: async () => null })
  assert.deepEqual(await resume(resumeAction('c1', 'm1')), { refused: 'the missions could not be read completely' }); assert.deepEqual(calls.launch, [])
  const thrown = rig({ read: async () => { throw new Error('io') } })
  await assert.rejects(thrown.resume(act), /io/); assert.equal(thrown.resume.busy(), false, 'the guard is released when the read throws')
})

test('resume: the preparation is reported busy from the first synchronous instant to the end, so the page can hide the action', async () => {
  const { resume, state } = rig(); let release; state.gate = new Promise(r => { release = r })
  assert.equal(resume.busy(), false)
  const p = resume(act); assert.equal(resume.busy(), true, 'busy before any asynchronous step, and before any `running` exists')
  assert.deepEqual(await resume(act), { refused: 'busy' }); assert.equal(resume.busy(), true, 'a refused second request does not release the first')
  release(); await p; assert.equal(resume.busy(), false)
})
