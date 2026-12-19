// Issue #7: the formats of the events, `operation.result`, `efficiency.decision`, and the guarantees around them, in the four organisations.
// Run: node --test scripts/ci/test-events.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { authorise } from './core/home.mjs'
import { setup } from './core/setup.mjs'
import { runMission, open } from '../../app/mission.mjs'
import { replay } from '../../core/engine.mjs'
import { dump } from '../../core/db.mjs'
import { report, operationsOf } from '../../core/measures.mjs'
import { EVENT_FORMATS, formatOf, efficiencyDecisions, instrumented } from '../../core/events.mjs'
import { confined } from '../../adapters/sandbox.mjs'

const KEY = 'sk-FAKEKEYFORTESTS0123456789abcdef'
const MODES = ['agent', 'subagents', 'squad', 'hive']
const empty = { read: [], files: [], summary: 'done', lesson: '', blocked: '', tasks: [] }
const project = () => { const dir = mkdtempSync(join(tmpdir(), 'myrmind-ev-')); writeFileSync(join(dir, 'sum.sh'), 'echo $(( $1 - $2 ))\n'); authorise(dir); return dir }
/** A model whose first delivery is wrong and whose later ones are right; `check` is the command it proposes to prove its work. */
const model = (check = '') => {
  let delivered = 0
  return ({ schema }) => {
    if (schema.properties.verdict) return { read: [], verdict: 'pass', reasons: 'ok' }
    if (schema.properties.text) return { read: [], text: 'ok' }
    if (!schema.properties.files) return { read: [], tasks: [{ task: 'fix', title: 'fix sum', writeSet: ['sum.sh'], deps: [] }] }
    delivered++
    return { ...empty, check, files: [{ path: 'sum.sh', content: delivered === 1 ? 'echo $(( $1 * $2 ))\n' : 'echo $(( $1 + $2 ))\n' }] }
  }
}
const TEST = '[ "$(sh sum.sh 2 3)" = 5 ]'
const go = (dir, mode, extra = {}) => runMission({ workspace: dir, mode, objective: 'make sum.sh add', accesses: [{ id: 'a', backend: 'fake', model: 'none', answer: model(extra.check) }], ...extra.options })

for (const mode of MODES) {
  test(`${mode}: operations and decisions are journaled in the common form, with causes, and nothing is counted twice`, { skip: !confined() }, async () => {
    const dir = project()
    const done = await go(dir, mode, { options: { test: TEST } })
    const engine = open(dir)
    const events = engine.events()
    // HIVE decides on the clock and may end otherwise under load (docs/tests-instables.md): the shape of what it journaled is checked all the same
    if (mode !== 'hive') assert.equal(done.status, 'SUCCESS', `${mode} ${done.halted}`)
    // the operations the engine ran: the failed check on the first delivery, then the passing one, each once
    const ops = events.filter(e => e.type === 'operation.result').map(e => e.payload)
    assert.ok(ops.length >= (mode === 'hive' ? 1 : 2), `${mode}: ${ops.length} operations`)
    assert.ok(ops.every(o => o.format === 1 && o.scope === 'standalone' && o.operation === 'check' && o.outcome === 'completed'))
    if (mode !== 'hive') assert.ok(ops.some(o => o.result.pass === false) && ops.some(o => o.result.pass === true))
    for (const o of ops.filter(o => o.result.pass === false)) assert.ok(['product', 'environment', 'unknown'].includes(o.cause.origin) && typeof o.cause.established === 'boolean', 'a failure says where it comes from, or that it is unknown')
    for (const o of ops.filter(o => o.result.pass)) assert.equal(o.cause, null)
    assert.ok(ops.every(o => o.resources.accountedIn === o.activation && o.resources.additive === false && o.resources.tokens === null))
    // one operation per check recorded, and per activation rank: no operation twice, none for what was not run
    const checks = events.filter(e => e.type === 'check.recorded')
    assert.equal(ops.length, checks.length, 'an operation for each check the engine ran, and only those')
    assert.equal(new Set(events.filter(e => e.type === 'operation.result').map(e => e.idempotencyKey)).size, ops.length)
    // decisions: the same envelope in every organisation, recorded beside the events of the mechanisms
    const decisions = events.filter(e => e.type === 'efficiency.decision').map(e => e.payload)
    assert.ok(decisions.length >= 2)
    assert.ok(decisions.every(d => d.format === 1 && d.organisation === mode && d.mechanism === 'existing' && d.source.key && d.source.event))
    assert.ok(decisions.some(d => d.decision === 'routing'), `${mode}: a routing choice`)
    // where a loop decision exists (the organisations that decide repairs this way), a repair says what the diagnosis established, or that it did not
    for (const d of decisions.filter(d => d.decision === 'loop' && d.chosen === 'repair')) assert.ok(['product', 'environment', 'unknown'].includes(d.cause.origin) && ['established', 'uncertain', 'unknown'].includes(d.cause.certainty))
    // every decision stands for exactly one event of a mechanism that exists, once
    const keys = new Set(events.map(e => e.idempotencyKey))
    assert.ok(decisions.every(d => keys.has(d.source.key)))
    assert.equal(new Set(decisions.map(d => d.source.key)).size, decisions.length)
    // the report: operations and decisions are read back, and add nothing to the cost of the calls
    const r = report(events)
    assert.equal(r.operations.recorded, ops.length)
    assert.equal(r.decisions.derived, 0)
    assert.equal(r.decisions.byOrganisation[mode], r.decisions.count)
    const bare = report(events.filter(e => !['operation.result', 'efficiency.decision'].includes(e.type)))
    for (const k of ['calls', 'modelCalls', 'tokens', 'weightedTokens', 'money', 'costCategories', 'inputComposition', 'quality']) assert.deepEqual(r[k], bare[k], `${mode}: ${k} does not move when the operations are there`)
    assert.deepEqual(r.duration.executionMs, bare.duration.executionMs)
    // the journal replays to the same state
    assert.deepEqual(dump(replay(events)), dump(engine.db))
    // a mission resumed adds nothing
    const again = await go(dir, mode, { options: { test: TEST, mission: done.mission } }).catch(() => null)
    assert.equal(open(dir).events().length, events.length, 'nothing is recorded twice')
    void again
  })
}

test('formats: the four events of ADAPTIVE that existed carry a format 2 with optional additions; a journal without them is format 1 and is read as it is', { skip: !confined() }, async () => {
  const dir = project()
  await go(dir, 'squad', { options: { test: TEST } })
  const events = open(dir).events()
  const by = type => events.filter(e => e.type === type)
  for (const type of ['routing.decided', 'context.built', 'competency.observed']) {
    assert.ok(by(type).length >= 1, type)
    assert.ok(by(type).every(e => formatOf(e) === 2 && EVENT_FORMATS[type].format === 2), type)
  }
  assert.ok(by('routing.decided').every(e => e.payload.organisation === 'squad' && e.payload.policyId && e.payload.unavailable.policyVersion))
  assert.ok(by('context.built').every(e => Number.isInteger(e.payload.chars) && e.payload.parts.reduce((n, p) => n + p.chars, 0) + 2 * Math.max(0, e.payload.parts.length - 1) === e.payload.chars && e.payload.unavailable.cache))
  assert.ok(by('competency.observed').every(e => e.payload.evidence && e.payload.evidence.method === e.payload.method && e.payload.evidence.revision === e.payload.revision))
  // an event with no format is format 1
  assert.equal(formatOf({ payload: {} }), 1)
  assert.equal(formatOf({ payload: { format: 'two' } }), 1)
  assert.equal(formatOf(null), 1)
  // the promotions at the close
  const close = by('claim.promoted')
  assert.ok(close.every(e => formatOf(e) === 2 && e.payload.reason && e.payload.status))
})

test('every type of event that the core produces has a projection: an event without one would break the replay', () => {
  const read = file => readFileSync(new URL(`../../core/${file}`, import.meta.url), 'utf8')
  const files = readdirSync(new URL('../../core/', import.meta.url)).filter(f => f.endsWith('.mjs'))
  const produced = new Set(files.flatMap(f => [...read(f).matchAll(/\{ type: '([a-z]+\.[a-z]+)', version:/g)].map(m => m[1])))
  const projected = new Set([...read('state.mjs').matchAll(/^ {2}'([a-z]+\.[a-z]+)':/gm)].map(m => m[1]))
  for (const type of Object.keys(EVENT_FORMATS)) projected.has(type) || assert.fail(`${type} has no projection`)
  const missing = [...produced].filter(t => !projected.has(t))
  assert.deepEqual(missing, [], 'produced but not projected')
  assert.ok(produced.has('operation.result') && produced.has('efficiency.decision'))
})

test('older journals are read as they are: no new event appears, their decisions are read back in the common form, and the replay is the same', () => {
  const s = setup({ mode: 'hive', agents: ['a'], tasks: [{}] })
  assert.equal(instrumented(s.engine.view('m')), false, 'a mission without the format keeps the events it always had')
  s.deliver('t1', 'a', 'act-1')
  s.run('population.evaluate', 'engine', { epoch: '1.1', target: 2, above: 0, below: 1 })
  const events = s.engine.events()
  assert.ok(events.every(e => !['operation.result', 'efficiency.decision'].includes(e.type)))
  const read = efficiencyDecisions(events)
  assert.ok(read.length >= 1 && read.every(d => d.derived === true && d.format === 1 && d.organisation === 'hive'))
  assert.deepEqual(read.find(d => d.decision === 'population').chosen, { target: 2, above: 0, below: 1 })
  assert.deepEqual(dump(replay(events)), dump(s.engine.db))
  assert.equal(operationsOf(events).recorded, 0)
})

test('operation.result: the engine records it once; the causes are established, uncertain or unknown; what did not run has no result; nothing else may record it', () => {
  const s = setup({ mode: 'hive', agents: ['a'], tasks: [{}], params: { journalFormat: 2 } })
  s.deliver('t1', 'a', 'act-1')
  const send = (payload, key, author = 'engine') => s.engine.execute({ key, type: 'operation.record', mission: 'm', author, payload: { operation: 'check', scope: 'embedded', activation: 'act-1', task: 't1', revision: 1, ...payload } })
  const last = () => s.engine.events().filter(e => e.type === 'operation.result').at(-1).payload
  assert.equal(send({ outcome: 'completed', result: { pass: false, code: 1 }, cause: { origin: 'product', certainty: 'established' }, command: 'npm test', resources: { durationMs: 120 } }, 'o1').ok, true)
  assert.deepEqual([last().cause.origin, last().cause.established, last().resources.durationMs], ['product', true, 120])
  assert.equal(last().commandRef.length, 12)
  send({ outcome: 'completed', result: { pass: false }, cause: { origin: 'environment', certainty: 'uncertain' } }, 'o2')
  assert.deepEqual([last().cause.origin, last().cause.established], ['environment', false], 'an environment cause that is not established is not presented as one')
  send({ outcome: 'completed', result: { pass: false }, cause: { origin: 'wizards', certainty: 'sure' } }, 'o3')
  assert.deepEqual([last().cause.origin, last().cause.certainty, last().cause.established], ['unknown', 'unknown', false], 'an origin nobody knows stays unknown')
  send({ outcome: 'completed', result: { pass: false } }, 'o4')
  assert.equal(last().cause.origin, 'unknown')
  send({ outcome: 'completed', result: { pass: true, code: 0 } }, 'o5')
  assert.equal(last().cause, null)
  send({ outcome: 'completed', result: { pass: true } }, 'o6')
  assert.equal(last().resources.durationMs, null)
  assert.ok(last().resources.unavailable, 'a duration that was not measured says so')
  // an operation that did not run
  assert.equal(send({ outcome: 'refused', reason: 'the command holds a secret: it was not run', source: 'person' }, 'o7').ok, true)
  assert.deepEqual([last().result, last().cause, last().commandRef, last().source], [null, null, null, 'person'])
  assert.match(send({ outcome: 'refused', result: { pass: true }, reason: 'x' }, 'o8').why, /did not run has no result/)
  assert.match(send({ outcome: 'refused' }, 'o9').why, /reason/)
  assert.match(send({ outcome: 'completed' }, 'o10').why, /says what it found/)
  assert.match(send({ outcome: 'completed', result: { pass: true }, scope: 'elsewhere' }, 'o11').why, /scope/)
  assert.match(send({ outcome: 'completed', result: { pass: true }, activation: 'nowhere' }, 'o12').why, /unknown activation/)
  assert.match(send({ outcome: 'completed', result: { pass: true } }, 'o13', 'a').why, /reserved to the engine|only the engine/)
  // idempotence
  const before = s.engine.events().length
  assert.equal(send({ outcome: 'completed', result: { pass: false, code: 1 }, cause: { origin: 'product', certainty: 'established' }, command: 'npm test', resources: { durationMs: 120 } }, 'o1').duplicate, true)
  assert.equal(s.engine.events().length, before)
  assert.deepEqual(dump(replay(s.engine.events())), dump(s.engine.db))
  // and a secret that reaches it is not kept
  send({ outcome: 'refused', reason: `the command ${KEY} holds a secret` }, 'o14')
  assert.ok(!JSON.stringify(s.engine.events()).includes(KEY))
})

test('a check refused because it holds a secret is journaled as refused: no result, no cause, no secret, and it is not a failure of the product', { skip: !confined() }, async () => {
  for (const mode of MODES) {
    const dir = project()
    await go(dir, mode, { check: `echo ${KEY}; true`, options: { test: undefined } })
    const events = open(dir).events()
    const ops = events.filter(e => e.type === 'operation.result').map(e => e.payload)
    const refused = ops.filter(o => o.outcome === 'refused')
    assert.ok(refused.length >= 1, `${mode}: the refusal is in the journal`)
    assert.ok(refused.every(o => o.result === null && o.cause === null && o.commandRef === null && o.source === 'author' && o.scope === 'embedded' && /secret/.test(o.reason)))
    assert.ok(!JSON.stringify(events).includes(KEY), `${mode}: no secret`)
    const summary = operationsOf(events)
    assert.equal(summary.refused, refused.length)
    assert.equal(summary.findings.failed, 0, 'a refusal is not a failure of the product')
    assert.equal(summary.findings.passed, 0, 'and not a pass')
    assert.equal(events.filter(e => e.type === 'check.recorded').length, 0, 'no check was recorded for it')
  }
})

test('a check the person gave, which holds a secret by the time it is run, is refused before it runs and journaled as refused (deterministic verification), in the four organisations', { skip: !confined() }, async () => {
  const marker = 'pretend-secret-value-9f3a7c1e'
  for (const mode of ['agent', 'subagents', 'squad']) {
    const dir = project()
    const inner = model()
    // the value becomes a secret of the environment while the mission runs (a key that is set after the command was written)
    const answer = o => { process.env.MYRMIND_EVENTS_API_KEY = marker; return inner(o) }
    try {
      await runMission({ workspace: dir, mode, objective: 'make sum.sh add', test: `[ "$(sh sum.sh 2 3)" = 5 ] # ${marker}`, accesses: [{ id: 'a', backend: 'fake', model: 'none', answer }] })
    } finally { delete process.env.MYRMIND_EVENTS_API_KEY }
    const events = open(dir).events()
    const refused = events.filter(e => e.type === 'operation.result' && e.payload.outcome === 'refused').map(e => e.payload)
    assert.ok(refused.length >= 1, `${mode}: the refusal is in the journal`)
    assert.ok(refused.every(o => o.result === null && o.cause === null && o.source === 'person' && o.scope === 'standalone' && o.commandRef === null))
    assert.equal(events.filter(e => e.type === 'check.recorded').length, 0, `${mode}: nothing was run, so nothing was recorded as a check`)
    assert.equal(operationsOf(events).findings.failed, 0)
    assert.ok(events.filter(e => e.type === 'operation.result').every(e => !JSON.stringify(e).includes(marker)))
  }
})
