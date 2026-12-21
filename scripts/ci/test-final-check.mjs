// The check of the whole objective, and the integrity of what counts as validated. Defect seen at stage 0 bis: HIVE asked for a
// deterministic task with the action `produce`, which the adapter did not know: three failed calls, an error halting the mission,
// and a success announced regardless. What must hold, in every mode: a check is deterministic when it can be, said once when it can
// not be run, a failed mandatory check forbids success, and what the engine ran is knowledge on the revision it ran on.
// Run: node --test scripts/ci/test-final-check.mjs
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { open } from '../../app/mission.mjs'
import { runMission } from './core/mission.mjs'
import { setup } from './core/setup.mjs'
import { authorise } from './core/home.mjs'
import { confined } from '../../adapters/sandbox.mjs'
import { trivialCheck } from '../../core/checks.mjs'

const project = () => { const dir = mkdtempSync(join(tmpdir(), 'myrmind-final-')); writeFileSync(join(dir, 'sum.sh'), 'echo $(( $1 - $2 ))\n'); authorise(dir); return dir }
const empty = { read: [], files: [], summary: 'done', lesson: '', blocked: '', tasks: [] }
const task = { task: 'fix-sum', title: 'Make sum.sh add', writeSet: ['sum.sh'], deps: [], tools: true }
const answer = check => o => {
  const p = o.prompt
  if (/Break the objective/.test(p)) return { read: [], tasks: [task] }
  if (/To change files, give in "files"/.test(p)) return { ...empty, files: [{ path: 'sum.sh', content: 'echo $(( $1 + $2 ))\n' }], check }
  if (o.schema?.properties?.verdict) return { read: [], verdict: 'pass', reasons: 'looks right' }
  if (o.schema?.properties?.directives) return { read: [], summary: '', directives: [] }
  return { read: [], text: 'No remark.' }
}
const go = (mode, check, dir = project(), extra = {}) => runMission({ ...extra, workspace: dir, mode, objective: 'make sum.sh add', approval: 'never', routing: { policy: 'fixed', fixed: 'm1.low' }, modality: 'managed',
  accesses: [{ id: 'm1', backend: 'fake', model: 'm', effort: 'low', modalities: ['managed'], answer: answer(check) }] }).then(done => ({ done, dir, events: open(dir).events() }))

test('HIVE: the check of the whole objective is run by the engine, without a model, and its pass is knowledge', { skip: !confined() }, async () => {
  const { done, events } = await go('hive', '[ "$(sh sum.sh 2 3)" = 5 ]')
  assert.equal(done.status, 'SUCCESS')
  const final = done.tasks.find(t => t.id === 'final-check')
  assert.equal(final.state, 'done', 'the final check was accepted')
  assert.equal(events.filter(e => e.type === 'activation.finished' && e.payload.outcome === 'error').length, 0, 'no impossible action was asked')
  const accepted = events.find(e => e.type === 'task.accepted' && e.payload.task === 'final-check')
  assert.equal(accepted.payload.proof.method, 'test', 'accepted on a test the engine ran, not on a word')
  const claim = events.find(e => e.type === 'claim.asserted' && /^check-/.test(e.payload.claim))
  assert.equal(claim.payload.kind, 'result'); assert.equal(claim.payload.conditions.revision, 1); assert.ok(claim.payload.files.length > 0, 'tied to the files it covered')
  assert.ok(events.find(e => e.type === 'evidence.attached' && e.payload.claim === claim.payload.claim && e.payload.author === 'engine' && e.payload.strength === 3))
})

test('HIVE: with nothing the engine can run, no final check is announced; the work keeps the validation it was given and is not called verified', { skip: !confined() }, async () => {
  for (const check of ['', 'true', 'echo ok; exit 0']) {
    const { done, events } = await go('hive', check)
    assert.equal(done.status, 'SUCCESS'); assert.equal(done.halted ?? null, null)
    assert.ok(!done.tasks.some(t => t.id === 'final-check'), 'nothing deterministic to run: no check is promised')
    assert.equal(events.filter(e => e.type === 'activation.finished' && e.payload.outcome === 'error').length, 0)
    assert.ok(!events.some(e => e.type === 'claim.asserted' && /^check-/.test(e.payload.claim)), 'no knowledge is made of a check that shows nothing')
    const d = done.tasks.find(t => t.id === 'fix-sum').delivery
    assert.equal(d.internalValidation, check ? 'trivial' : 'none', 'never "passed" on a command that proves nothing')
  }
})

test('a command given by the person that proves nothing (`true`) is no check: the mandatory final check stays unverified, the mission is not a success', { skip: !confined() }, async () => {
  const { done, events } = await go('hive', '', project(), { test: 'true' })
  assert.ok(['PARTIAL', 'BLOCKED'].includes(done.status), `${done.status}: unverified is never a success`); assert.equal(done.halted ?? null, null)
  for (const t of done.tasks) assert.equal(t.state, 'waiting', `${t.id}: unverified, neither accepted nor dropped`)
  assert.equal(events.filter(e => e.type === 'task.unverifiable').length, 1, 'said once')
  assert.equal(events.filter(e => e.type === 'activation.finished' && e.payload.outcome === 'error').length, 0)
  assert.ok(!events.some(e => e.type === 'task.accepted' && e.payload.proof.method === 'test'), 'nothing was accepted on a test that tests nothing')
  const real = await go('hive', '', project(), { test: '[ "$(sh sum.sh 2 3)" = 5 ]' })
  assert.equal(real.done.status, 'SUCCESS', 'a command that runs the work is a check'); assert.equal(real.done.tasks.find(t => t.id === 'final-check').state, 'done')
})

test('a trivial command is a bound on what a pass demonstrates: shell words and constants are trivial, a command that runs the project is not', () => {
  for (const c of ['true', ':', 'exit 0', 'echo ok', 'echo ok; exit 0', 'sleep 1 && true', '[ 1 = 1 ]', 'test -f sum.sh', 'ls', '']) assert.equal(trivialCheck(c), true, c)
  for (const c of ['sh sum.sh 2 3', '[ "$(sh sum.sh 2 3)" = 5 ]', 'npm test', 'node --test', 'python -m pytest', 'echo $(sh sum.sh 2 3)', 'true && npm test']) assert.equal(trivialCheck(c), false, c)
})

for (const mode of ['subagents', 'squad']) {
  test(`${mode}: a check that nothing can run does not halt the mission and is not repeated`, { skip: !confined() }, async () => {
    const { done, events } = await go(mode, '')
    assert.equal(done.halted ?? null, null)
    assert.ok(events.filter(e => e.type === 'task.unverifiable').length <= 1)
    assert.equal(events.filter(e => e.type === 'activation.finished' && e.payload.outcome === 'error').length, 0)
  })
}

test('a failed mandatory check forbids success, even when every criterion is met; an optional one does not', () => {
  const s = setup({ mode: 'hive', tasks: [{}] })
  s.deliver('t1', 'a', 'x1')
  s.ok(...s.verdict('t1', 'b', 'independent_review'))
  s.ok('task.propose', 'engine', { task: 'chk', criteria: [], writeSet: [], maxAttempts: 1, requirements: { kind: 'cognitive', verifiability: 'test', mandatory: true } })
  s.deliver('chk', 'a', 'x2')
  s.ok(...s.verdict('chk', 'engine', 'test', 'fail', ['exit 1']))
  assert.equal(s.view().task('chk').state, 'failed')
  s.no(/mandatory check is not satisfied.*chk/, 'mission.close', 'engine', { status: 'SUCCESS' })
  s.ok('mission.close', 'engine', { status: 'PARTIAL' })
  const o = setup({ mode: 'hive', tasks: [{}] })
  o.deliver('t1', 'a', 'x1'); o.ok(...o.verdict('t1', 'b', 'independent_review'))
  o.ok('task.propose', 'engine', { task: 'opt', criteria: [], writeSet: [], maxAttempts: 1, requirements: { kind: 'cognitive', verifiability: 'test' } })
  o.deliver('opt', 'a', 'x2'); o.ok(...o.verdict('opt', 'engine', 'test', 'fail', ['exit 1']))
  o.ok('mission.close', 'engine', { status: 'SUCCESS' })
})

test('a mandatory check that can not be run leaves the mission unverified, never a success; an optional one of the whole project is dropped', () => {
  const m = setup({ mode: 'hive', tasks: [{}] })
  m.deliver('t1', 'a', 'x1'); m.ok(...m.verdict('t1', 'b', 'independent_review'))
  m.ok('task.propose', 'engine', { task: 'chk', criteria: [], writeSet: [], maxAttempts: 1, requirements: { kind: 'cognitive', verifiability: 'test', scope: 'mission', mandatory: true } })
  m.deliver('chk', 'a', 'x2')
  m.ok('task.unverifiable', 'engine', { task: 'chk', revision: 1, reason: 'no sandbox' })
  assert.equal(m.view().task('chk').state, 'waiting')
  m.no(/not satisfied|still open/, 'mission.close', 'engine', { status: 'SUCCESS' })
  m.ok('mission.close', 'engine', { status: 'PARTIAL' })
  const o = setup({ mode: 'hive', tasks: [{}] })
  o.deliver('t1', 'a', 'x1'); o.ok(...o.verdict('t1', 'b', 'independent_review'))
  o.ok('task.propose', 'engine', { task: 'opt', criteria: [], writeSet: [], maxAttempts: 1, requirements: { kind: 'cognitive', verifiability: 'test', scope: 'mission' } })
  o.deliver('opt', 'a', 'x2'); o.ok('task.unverifiable', 'engine', { task: 'opt', revision: 1, reason: 'no sandbox' })
  assert.equal(o.view().task('opt').state, 'cancelled')
  o.ok('mission.close', 'engine', { status: 'SUCCESS' })
})

test('what counts as validated: only the engine says a check could not run, and only on the delivered revision', () => {
  const s = setup({ mode: 'hive', tasks: [{}] })
  s.deliver('t1', 'a', 'x1')
  s.no(/only the engine/, 'task.unverifiable', 'a', { task: 't1', revision: 1, reason: 'r' })
  s.no(/revision 1 expected/, 'task.unverifiable', 'engine', { task: 't1', revision: 7, reason: 'r' })
  s.no(/only the engine/, 'check.record', 'a', { task: 't1', revision: 1, activation: 'x1', command: 'true', pass: true })
  s.no(/not the delivered revision/, 'check.record', 'engine', { task: 't1', revision: 3, activation: 'x1', command: 'true', pass: true })
})

test('a failed check is a failure claim, never a positive one; a pass is a result tied to its files, stale once they change', () => {
  const s = setup({ mode: 'hive', tasks: [{}, {}] })
  s.deliver('t1', 'a', 'x1'); s.deliver('t2', 'a', 'x2')
  s.ok('check.record', 'engine', { task: 't1', revision: 1, activation: 'x1', command: 'sh t.sh', pass: false, code: 1, files: [{ path: 'src/1/a.js', hash: 'h1' }] })
  s.ok('check.record', 'engine', { task: 't2', revision: 1, activation: 'x2', command: 'sh t.sh', pass: true, code: 0, files: [{ path: 'src/2/b.js', hash: 'h1' }] })
  const claims = s.engine.db.prepare('SELECT id, kind, status FROM claims ORDER BY id').all()
  const failed = claims.find(c => /t1/.test(String(c.id))), passed = claims.find(c => /t2/.test(String(c.id)))
  assert.equal(failed.kind, 'failure'); assert.equal(passed.kind, 'result')
  assert.equal(s.engine.db.prepare("SELECT COUNT(*) AS n FROM claims WHERE id LIKE '%t1%' AND kind = 'result'").get().n, 0)
  s.ok('files.changed', 'engine', { files: [{ path: 'src/2/b.js', hash: 'h2' }] })
  assert.equal(s.engine.db.prepare('SELECT stale FROM claims WHERE id = ?').get(passed.id).stale ? 1 : 0, 1, 'a later change makes the proof obsolete')
})
