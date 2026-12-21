// Proof of a validation, observed perimeter, blocking, addressing by competence, routing policies and sessions.
// Run: node --test scripts/ci/test-runtime.mjs
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, unlinkSync, renameSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setup } from './core/setup.mjs'
import { simulate } from '../../sim/run.mjs'
import { replay } from '../../core/engine.mjs'
import { dump } from '../../core/db.mjs'
import { snapshot, changes, touched } from '../../core/perimeter.mjs'
import { choose } from '../../core/sessions.mjs'
import { post } from '../../strategies/team/posts.mjs'

const MODES = ['agent', 'subagents', 'squad', 'hive']
const of = (journal, type) => journal.filter(e => e.type === type)

test('a declaration is never a validation: a pass rests on a verification that ran, on this revision, by its author', () => {
  const s = setup({ agents: ['a', 'b', 'c'] })
  s.deliver('t1', 'a', 'x1')
  const verdict = { task: 't1', revision: 1, method: 'independent_review', verdict: 'pass', evidence: ['looks good'] }
  s.no(/no finished verification/, 'task.verdict', 'b', verdict)
  s.no(/no finished verification/, 'task.verdict', 'b', { ...verdict, execution: 'x1' }) // the production itself
  s.ok('activation.start', 'engine', { activation: 'v', agent: 'b', task: 't1', action: 'verify', model: 'x', estimate: 1 })
  s.no(/no finished verification/, 'task.verdict', 'b', { ...verdict, execution: 'v' })
  s.ok('activation.finish', 'engine', { activation: 'v', outcome: 'ok', verdict: 'fail', usage: null })
  s.no(/not the one/, 'task.verdict', 'b', { ...verdict, execution: 'v' })
  s.no(/did not run/, 'task.verdict', 'c', { ...verdict, execution: 'v' })
  s.no(/another agent/, 'task.verdict', 'a', { ...verdict, execution: 'v' })
  s.ok('task.verdict', 'b', { ...verdict, verdict: 'fail', execution: 'v' })
  // The next revision needs its own verification.
  s.deliver('t1', 'a', 'x2')
  s.no(/no finished verification/, 'task.verdict', 'b', { ...verdict, revision: 2, verdict: 'fail', execution: 'v' })
})

test('the authorised methods follow the task; a person can validate', () => {
  const s = setup({ tasks: [{ requirements: { validation: ['user'] } }, { requirements: { verifiability: 'test' } }] })
  s.deliver('t1', 'a', 'x1')
  s.no(/validated by user/, ...s.verdict('t1', 'b', 'independent_review'))
  s.ok(...s.verdict('t1', 'user', 'user'))
  s.deliver('t2', 'a', 'x2')
  s.no(/validated by test or user/, ...s.verdict('t2', 'b', 'independent_review'))
  s.ok(...s.verdict('t2', 'engine', 'test'))
  assert.equal(s.view().task('t2').proof.revision, 1)
})

test('observed changes: creations, edits, deletions and moves; links are not followed', () => {
  const root = mkdtempSync(join(tmpdir(), 'myrmind-'))
  try {
    mkdirSync(join(root, 'src'))
    for (const [name, content] of [['src/edit', 'a'], ['src/drop', 'b'], ['src/move', 'c']]) writeFileSync(join(root, name), content)
    const before = snapshot(root)
    writeFileSync(join(root, 'src/edit'), 'a2')
    unlinkSync(join(root, 'src/drop'))
    renameSync(join(root, 'src/move'), join(root, 'moved'))
    writeFileSync(join(root, 'src/new'), 'd')
    symlinkSync('/etc', join(root, 'src/link'))
    const found = changes(before, snapshot(root))
    assert.deepEqual(found, { created: ['src/link', 'src/new'], modified: ['src/edit'], deleted: ['src/drop'], moved: [['src/move', 'moved']] })
    assert.deepEqual(touched(found), ['moved', 'src/drop', 'src/edit', 'src/link', 'src/move', 'src/new'])
  } finally { rmSync(root, { recursive: true, force: true }) }
})

function workspace(mode = 'hive', tasks = [{ writeSet: ['src/a/'] }]) {
  const s = setup({ mode, params: { workspace: true }, agents: mode === 'squad' ? [] : ['a'], tasks })
  if (mode === 'squad') {
    s.ok('agent.create', 'orch', { agent: 'a', role: 'member', parent: 'orch', profile: post({ general: 0.85 }, 0) })
    s.ok('task.assign', 'orch', { task: 't1', agent: 'a' })
  }
  const token = s.lease('t1', 'a')
  s.start('x', 'a', 't1')
  return { s, token }
}
const record = (files, extra = {}) => ['changes.record', 'engine', { activation: 'x', changes: { modified: files, ...extra } }]

test('nothing is published unobserved, and a change out of bounds quarantines the task', () => {
  let { s, token } = workspace()
  const deliver = () => ['task.deliver', 'a', { task: 't1', token, revision: 1, model: 'x' }]
  s.finish('x')
  s.no(/not observed/, ...deliver())
  s.ok(...record(['src/a/f']))
  s.ok(...deliver())
  for (const outside of [{ modified: ['src/b/f'] }, { modified: [], deleted: ['README'] }, { modified: [], moved: [['src/a/f', 'elsewhere']] }, { modified: [], created: ['src/ab'] }]) {
    ({ s, token } = workspace())
    s.ok(...record([], outside))
    assert.equal(s.view().task('t1').state, 'waiting')
    assert.ok(of(s.engine.events(), 'user.notified').length)
    s.finish('x')
    s.no(/not held/, ...deliver())
  }
})

test('the mandate is checked again at publication', () => {
  const { s, token } = workspace('squad')
  s.finish('x')
  s.ok(...record(['src/a/f']))
  s.ok('mandate.set', 'orch', { agent: 'a', scope: ['docs/'] })
  s.no(/mandate/, 'task.deliver', 'a', { task: 't1', token, revision: 1, model: 'x' })
})

test('every mode: stray writes are caught, blocked calls are answered or reach the user', async () => {
  for (const mode of MODES) {
    const stray = await simulate(mode, { seed: 3, params: { workspace: true } }, { world: { strayRate: 0.3 } })
    assert.ok(of(stray.journal, 'task.quarantined').length, `${mode} quarantine`)
    const quarantined = new Set(of(stray.journal, 'task.quarantined').map(e => e.payload.task))
    assert.ok(of(stray.journal, 'task.accepted').every(e => !quarantined.has(e.payload.task)), `${mode} published out of bounds`)
    assert.notEqual(stray.metrics.status, 'SUCCESS')

    const run = await simulate(mode, { seed: 3, tasks: 4 }, { world: { blockRate: 0.6 } })
    assert.ok(of(run.journal, 'task.blocked').length, `${mode} blocked`)
    const sent = of(run.journal, 'message.sent').map(e => e.payload).filter(m => m.thread.startsWith('blocked-'))
    if (mode === 'agent') assert.ok(sent.every(m => m.to === 'user') && run.metrics.status !== 'SUCCESS', mode)
    else {
      assert.ok(of(run.journal, 'task.ready').length, `${mode}: freed by an answer`)
      if (mode !== 'hive') assert.ok(sent.filter(m => m.intent === 'REQUEST').every(m => m.to === 'orch'), `${mode} goes up`)
    }
    assert.deepEqual(dump(replay(run.journal)), dump(run.engine.db))
  }
})

test('hive: help is addressed by competence, and a direct message stays possible', () => {
  const s = setup({ agents: ['a', 'b', 'c'] })
  s.deliver('t1', 'c', 'x1')
  s.ok(...s.verdict('t1', 'b', 'independent_review'))
  const asked = s.ok('message.send', 'a', { to: { domain: 'general' }, intent: 'REQUEST', content: 'who knows this?' })
  assert.equal(asked.events[0].payload.to, 'c') // the one with a verified success
  s.ok('message.send', 'a', { to: 'b', intent: 'ASK', content: 'and you?' })
  const d = setup({ mode: 'subagents' })
  d.no(/needs peers/, 'message.send', 'a', { to: { domain: 'general' }, intent: 'ASK', content: 'x' })
})

const base = { version: '1', provider: 'p', access: 'free_api', adapter: 'scripted', capabilities: [], contextWindow: 100000, maxParallel: 4 }
const resources = [
  { ...base, id: 'first', model: 'm1', quality: 0.3, price: { input: 0, output: 0 }, latencyMs: 9000 },
  { ...base, id: 'strong', model: 'm2', quality: 0.95, price: { input: 3, output: 15 }, latencyMs: 3000 },
  { ...base, id: 'spent', model: 'm3', quality: 1, quotaUsed: 1 },
]

test('routing policies are interchangeable, journalled, and the same for the four modes', async () => {
  const chosen = async (mode, routing, extra = {}) => {
    const run = await simulate(mode, { seed: 2, criticalShare: 1, params: { resources, routing }, ...extra })
    const decisions = of(run.journal, 'routing.decided').map(e => e.payload)
    assert.equal(decisions.length, of(run.journal, 'activation.started').filter(e => e.payload.model).length, `${mode}: one reason per call`)
    return decisions
  }
  for (const mode of MODES) {
    assert.ok((await chosen(mode, { policy: 'first' })).every(d => d.resource === 'first' || d.rejected.some(r => r.why === 'avoided by the mandate')), mode)
    const multi = await chosen(mode, { policy: 'multi' })
    assert.ok(multi.some(d => d.resource === 'strong'), mode)
    assert.ok(multi.every(d => d.candidates.length && d.rejected.some(r => r.why === 'quota exhausted')), mode)
  }
  assert.ok((await chosen('agent', { policy: 'fixed', fixed: 'strong' })).every(d => d.resource === 'strong'))
  const none = await simulate('agent', { seed: 2, params: { resources, routing: { policy: 'fixed', fixed: 'spent' } } })
  assert.equal(of(none.journal, 'activation.started').length, 0, 'no silent fallback')
  assert.ok((await chosen('agent', { policy: 'multi', weights: { cost: 5 } })).some(d => d.resource === 'first'), 'preferences change the choice')
  assert.ok((await chosen('hive', { policy: 'adaptive' })).length)
  await assert.rejects(simulate('agent', { params: { routing: { policy: 'mission' } } }), /routing: one of/)
})

test('sessions: a conversation is not an identity; it is continued, or rebuilt from the state', async () => {
  const last = { id: 's', resource: 'r', turns: 2, context: 100, state: 'open' }
  const ask = o => choose({ policy: 'hybrid', last, resource: 'r', window: 1000, canResume: true, ...o })
  assert.equal(ask({}).resume, true)
  for (const [o, why] of [[{ policy: 'stateless' }, 'stateless'], [{ canResume: false }, 'this access can not resume'], [{ resource: 'other' }, 'other resource'],
    [{ last: { ...last, state: 'broken' } }, 'last session broken'], [{ last: { ...last, context: 600 } }, 'context full'], [{ last: { ...last, turns: 8 } }, 'too many turns']]) {
    assert.deepEqual(ask(o), { resume: false, why })
  }
  assert.equal(ask({ policy: 'stateful', last: { ...last, context: 900, turns: 30 } }).resume, true)
  for (const mode of MODES) {
    for (const sessions of ['stateless', 'stateful', 'hybrid']) {
      const run = await simulate(mode, { seed: 4, params: { sessions } }, { world: { errorRate: 0.1 } })
      const used = of(run.journal, 'session.used').map(e => e.payload)
      assert.equal(used.length, of(run.journal, 'activation.started').filter(e => e.payload.model).length)
      if (sessions === 'stateless') assert.ok(used.every(u => !u.resume))
      else assert.ok(used.some(u => u.resume), `${mode} ${sessions}`)
      // A new session on work already started is told where it stands.
      if (sessions === 'stateless') assert.ok(used.some(u => u.checkpoint?.calls > 0), `${mode} checkpoint`)
      assert.deepEqual(dump(replay(run.journal)), dump(run.engine.db))
    }
  }
})

test('every mode survives an interruption: unknown calls are not resumed and the mission continues', async () => {
  for (const mode of MODES) {
    const run = await simulate(mode, { seed: 5, params: { sessions: 'stateful' } }, { world: { hangRate: 0.2 } })
    assert.ok(of(run.journal, 'session.used').length)
    assert.deepEqual(dump(replay(run.journal)), dump(run.engine.db))
  }
})
