// The check of the whole objective, and the integrity of what counts as validated. Defect seen at stage 0 bis: HIVE asked for a
// deterministic task with the action `produce`, which the adapter did not know: three failed calls, an error halting the mission,
// and a success announced regardless. What must hold, in every mode: a check is deterministic when it can be, said once when it can
// not be run, a failed mandatory check forbids success, and what the engine ran is knowledge on the revision it ran on.
// Run: node --test scripts/ci/test-final-check.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runMission, open } from '../../app/mission.mjs'
import { setup } from './core/setup.mjs'
import { authorise } from './core/home.mjs'
import { confined } from '../../adapters/sandbox.mjs'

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
const go = (mode, check, dir = project()) => runMission({ workspace: dir, mode, objective: 'make sum.sh add', approval: 'never', routing: { policy: 'fixed', fixed: 'm1.low' }, modality: 'managed',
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

test('HIVE: with nothing the engine can run, the final check is dropped once, with its reason; no failure, no repeat, no halt', { skip: !confined() }, async () => {
  const { done, events } = await go('hive', '')
  assert.equal(done.status, 'SUCCESS'); assert.equal(done.halted ?? null, null)
  const said = events.filter(e => e.type === 'task.unverifiable')
  assert.equal(said.length, 1, 'said once'); assert.match(said[0].payload.reason, /no check to run/)
  assert.equal(done.tasks.find(t => t.id === 'final-check').state, 'cancelled')
  assert.equal(events.filter(e => e.type === 'activation.finished' && e.payload.outcome === 'error').length, 0)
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
  s.no(/mandatory check failed: chk/, 'mission.close', 'engine', { status: 'SUCCESS' })
  s.ok('mission.close', 'engine', { status: 'PARTIAL' })
  const o = setup({ mode: 'hive', tasks: [{}] })
  o.deliver('t1', 'a', 'x1'); o.ok(...o.verdict('t1', 'b', 'independent_review'))
  o.ok('task.propose', 'engine', { task: 'opt', criteria: [], writeSet: [], maxAttempts: 1, requirements: { kind: 'cognitive', verifiability: 'test' } })
  o.deliver('opt', 'a', 'x2'); o.ok(...o.verdict('opt', 'engine', 'test', 'fail', ['exit 1']))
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
