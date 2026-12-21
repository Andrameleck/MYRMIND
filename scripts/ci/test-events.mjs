// Issue #7: the formats of the events, `operation.result`, `efficiency.decision`, and the guarantees around them, in the four organisations.
// Run: node --test scripts/ci/test-events.mjs
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { authorise } from './core/home.mjs'
import { setup } from './core/setup.mjs'
import { open } from '../../app/mission.mjs'
import { runMission } from './core/mission.mjs'
import { replay } from '../../core/engine.mjs'
import { dump } from '../../core/db.mjs'
import { report, operationsOf } from '../../core/measures.mjs'
import { EVENT_FORMATS, formatOf, efficiencyDecisions, instrumented, settledOperations } from '../../core/events.mjs'
import { DESCRIPTIVE_EVENTS, logicalSeq } from '../../core/sequence.mjs'
import { createEngine } from '../../core/engine.mjs'
import { simulate } from '../../sim/run.mjs'
import { createAgentAdapter } from '../../adapters/agent.mjs'
import { fakeBackend } from '../../adapters/backends/fake.mjs'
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
  assert.equal(send({ outcome: 'completed', result: { pass: false, code: 1 }, cause: { origin: 'product', certainty: 'established' }, commandRef: 'abcdef0123456789', resources: { durationMs: 120 } }, 'o1').ok, true)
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
  assert.equal(send({ outcome: 'completed', result: { pass: false, code: 1 }, cause: { origin: 'product', certainty: 'established' }, commandRef: 'abcdef0123456789', resources: { durationMs: 120 } }, 'o1').duplicate, true)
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
  for (const mode of MODES) {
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

// ---------------------------------------------------------------------------------------------------------------------------
// Review of the first version of this issue: neutrality of the instrumentation, interruption, meaning of an operation.

const KINDS = ['mixed', 'interdisciplinary']
/** A journal as the decisions see it: no physical number, no identifier of the journal, and none of the events that only describe. */
const seen = journal => journal.filter(e => !DESCRIPTIVE_EVENTS.includes(e.type)).map(e => {
  const payload = e.type === 'mission.created' ? { ...e.payload, params: { ...e.payload.params, journalFormat: undefined } } : e.payload
  return JSON.stringify([e.type, e.mission, e.mode, e.author, e.at, e.version, payload])
})

for (const mode of MODES) {
  test(`${mode}: the same scenario, seed and logical clock give the same assignments, recipients, recruitments, arbitrations, revisions and results in journal formats 1 and 2`, async () => {
    for (const shape of KINDS) for (const seed of [1, 2]) {
      const peerShare = mode === 'squad' && shape === 'interdisciplinary' ? 0.3 : 0
      const options = { seed, shape, tasks: 8, peerShare }
      const one = await simulate(mode, options)
      const two = await simulate(mode, { ...options, params: { journalFormat: 2 } })
      try {
        const described = two.journal.filter(e => DESCRIPTIVE_EVENTS.includes(e.type)).length
        if (mode === 'subagents' || mode === 'hive') assert.ok(described > 0, `${mode} ${shape} s${seed}: format 2 does journal more (the comparison is not empty)`)
        else assert.ok(two.journal.length >= one.journal.length)
        assert.equal(one.journal.some(e => DESCRIPTIVE_EVENTS.includes(e.type)), false)
        const a = seen(one.journal), b = seen(two.journal)
        const at = a.findIndex((x, i) => x !== b[i])
        assert.equal(at === -1 && a.length === b.length, true, `${mode} ${shape} s${seed}: first difference at event ${at}: ${a[at]} / ${b[at]}`)
        // and what it ended on: the tasks, who produced them, with which model, how many revisions, the agents, the metrics
        const state = r => JSON.stringify([r.engine.view(r.mission).tasks.map(t => [t.id, t.state, t.revision, t.producer, t.model, t.assignee]), r.engine.view(r.mission).agents.map(x => [x.id, x.role, x.state]), r.metrics])
        assert.equal(state(two), state(one))
      } finally { one.engine.close(); two.engine.close() }
    }
  })
}

test('what decides reads the logical sequence: identifiers and the draw of an addressee do not move when events that only describe come in between', () => {
  const build = describe => {
    const s = setup({ mode: 'hive', agents: ['a', 'b', 'c', 'd'], tasks: [{}, {}], params: { journalFormat: 2 } })
    s.deliver('t1', 'a', 'act-1')
    if (describe) for (let i = 0; i < 3; i++) s.run('operation.record', 'engine', { operation: 'check', scope: 'embedded', activation: 'act-1', task: 't1', revision: 1, outcome: 'unavailable', reason: 'x' })
    const sent = s.run('message.send', 'a', { to: { domain: 'general' }, intent: 'REQUEST', content: 'help', task: 't1', replyExpected: true })
    const m = s.engine.events().filter(e => e.type === 'message.sent').at(-1)
    return { s, ok: sent.ok, id: m?.payload.message, thread: m?.payload.thread, to: m?.payload.to, logical: logicalSeq(s.engine.db) }
  }
  const plain = build(false), described = build(true)
  assert.equal(plain.ok, true)
  assert.deepEqual([described.id, described.thread, described.to], [plain.id, plain.thread, plain.to], 'same identifiers, same addressee')
  assert.equal(described.logical, plain.logical)
  assert.ok(described.s.engine.lastSeq() > plain.s.engine.lastSeq(), 'the journal itself is longer')
})

test('an interruption between the end of an activation and what it ran can not lose or double anything: they are stored together, or not at all', () => {
  let armed = true
  const s = setup({ mode: 'hive', agents: ['a'], tasks: [{}], params: { journalFormat: 2 }, hooks: { beforeCommit: c => { if (armed && c.type === 'activation.finish') { armed = false; throw new Error('interrupted') } } } })
  const token = s.lease('t1', 'a')
  s.start('act-1', 'a', 't1')
  const ops = [{ operation: 'check', outcome: 'completed', scope: 'embedded', result: { pass: false, code: 1, trivial: false }, cause: { origin: 'product', certainty: 'established' }, source: 'author' },
    { operation: 'check', outcome: 'refused', scope: 'embedded', source: 'author', reason: 'the command holds a secret: it was not run' }]
  const finish = () => s.engine.execute({ key: 'finish:m:act-1', type: 'activation.finish', mission: 'm', author: 'engine', payload: { activation: 'act-1', outcome: 'ok', usage: { input: 5, output: 1 }, operations: ops } })
  const before = s.engine.events().length
  assert.throws(finish, /interrupted/)
  assert.equal(s.engine.events().length, before, 'nothing of it is kept: neither the end nor the operations')
  assert.equal(s.engine.view('m').activation('act-1').state, 'running', 'the activation is still open, so it is settled again')
  const done = finish()
  assert.equal(done.ok, true)
  const after = s.engine.events()
  assert.equal(after.length, before + 3, 'the end, and each operation once')
  assert.deepEqual(after.slice(-3).map(e => e.type), ['activation.finished', 'operation.result', 'operation.result'])
  assert.equal(finish().duplicate, true, 'settled again: a duplicate')
  assert.equal(s.engine.events().length, before + 3, 'no operation twice')
  assert.deepEqual(dump(replay(s.engine.events())), dump(s.engine.db))
  void token
})

test('an end that the engine refuses keeps none of the operations that came with it', () => {
  const s = setup({ mode: 'hive', agents: ['a'], tasks: [{}], params: { journalFormat: 2 } })
  s.lease('t1', 'a')
  s.start('act-1', 'a', 't1')
  const bad = s.engine.execute({ key: 'f', type: 'activation.finish', mission: 'm', author: 'engine', payload: { activation: 'act-1', outcome: 'ok', operations: [{ operation: 'check', outcome: 'completed', scope: 'embedded' }] } })
  assert.equal(bad.ok, false)
  assert.match(bad.why, /says what it found/)
  assert.equal(s.engine.events().filter(e => e.type === 'operation.result' || e.type === 'activation.finished').length, 0)
  const wrongKind = s.engine.execute({ key: 'g', type: 'activation.finish', mission: 'm', author: 'engine', payload: { activation: 'act-1', outcome: 'error', operations: [{ operation: 'activation', outcome: 'completed', scope: 'standalone', result: { pass: true } }] } })
  assert.match(wrongKind.why, /only a check has a finding/)
})

test('a journal that is not of format 2 ignores the operations an activation brings: nothing is stored that the format does not know', () => {
  const s = setup({ mode: 'hive', agents: ['a'], tasks: [{}] })
  s.lease('t1', 'a')
  s.start('act-1', 'a', 't1')
  const done = s.engine.execute({ key: 'f', type: 'activation.finish', mission: 'm', author: 'engine', payload: { activation: 'act-1', outcome: 'ok', usage: { input: 1, output: 1 }, operations: [{ operation: 'check', outcome: 'unavailable', scope: 'embedded', reason: 'x' }] } })
  assert.equal(done.ok, true)
  assert.equal(s.engine.events().some(e => e.type === 'operation.result'), false)
})

test('an operation says what it is: a failed deterministic activation is not a check, a trivial pass is not a proof, a technical failure is not a finding, an activation lost is unknown', () => {
  const a = { kind: 'deterministic', action: 'verify', task: 't1', revision: 1 }
  // a deterministic activation that fails
  const failed = settledOperations(a, { status: 'error', why: 'no deterministic action: x' })
  assert.deepEqual(failed.map(o => [o.operation, o.outcome, o.action, o.scope]), [['activation', 'failed', 'verify', 'standalone']])
  assert.equal(failed[0].result, undefined)
  const timed = settledOperations(a, { status: 'timeout' })
  assert.deepEqual(timed.map(o => [o.operation, o.outcome]), [['activation', 'unknown']], 'no answer: what it found is unknown, not failed and not passed')
  // a model call that fails has no operation of its own: nothing says it ran a check
  assert.deepEqual(settledOperations({ kind: 'cognitive', action: 'produce' }, { status: 'error', why: 'boom' }), [])
  // checks: the execution passed, and whether it can stand as a proof is another matter
  const checks = settledOperations(a, { status: 'ok', output: { checks: [{ command: 'true', pass: true, code: 0, trivial: true }, { command: 'npm test', pass: true, code: 0, trivial: false }, { command: 'npm test', pass: false, code: 1, origin: 'environment', certainty: 'uncertain' }] } })
  assert.deepEqual(checks.map(o => [o.result.pass, o.result.trivial]), [[true, true], [true, false], [false, false]])
  const engine = createEngine()
  const s = setup({ mode: 'hive', agents: ['a'], tasks: [{}], params: { journalFormat: 2 } })
  s.lease('t1', 'a'); s.start('act-1', 'a', 't1')
  const stored = checks.map((o, i) => s.engine.execute({ key: `o${i}`, type: 'operation.record', mission: 'm', author: 'engine', payload: { ...o, activation: 'act-1' } }).ok)
  assert.deepEqual(stored, [true, true, true])
  const results = s.engine.events().filter(e => e.type === 'operation.result').map(e => e.payload)
  assert.deepEqual(results.map(o => o.result.admissible), [false, true, false], 'a trivial pass and a failure are not admissible as proof; a real pass is')
  assert.match(results[0].result.inadmissibleBecause, /trivial/)
  assert.equal(results[1].result.inadmissibleBecause, undefined)
  assert.deepEqual([results[2].cause.origin, results[2].cause.established], ['environment', false], 'an uncertain cause is not an established one')
  assert.equal(results[0].cause, null)
  void engine
})

test('a check of the author that could not be carried out (not refused) is journaled as failed, without any result of a test, and the delivery is not turned into a failure', { skip: !confined() }, async () => {
  const dir = project()
  const exec = async () => { throw new Error('the sandbox could not start') }
  const adapter = createAgentAdapter({ workspace: dir, exec, backends: { x: fakeBackend({ answer: () => ({ ...empty, check: '[ 1 = 1 ] && echo fine', files: [{ path: 'sum.sh', content: 'echo $(( $1 + $2 ))\n' }] }) }) } })
  adapter.start({ activation: 'a1', agent: 'solo', task: 't', action: 'produce', kind: 'cognitive', model: 'x', prompt: 'p', writeSet: ['sum.sh'], revision: 1, configuration: { group: 'x', modality: 'managed' } })
  let done = null
  while (!done) done = await adapter.next(Date.now() + 1000)
  assert.equal(done.status, 'ok')
  assert.equal(done.output.checks, undefined, 'no result of any test')
  const ops = settledOperations({ kind: 'cognitive', action: 'produce', task: 't', revision: 1 }, done)
  assert.deepEqual(ops.map(o => [o.operation, o.outcome, o.source, o.scope, o.result]), [['check', 'failed', 'author', 'embedded', undefined]])
  assert.match(ops[0].reason, /could not be carried out: the sandbox could not start/)
})

test('a trivial command of the author is kept trivial and is not admissible as proof, through a whole mission', { skip: !confined() }, async () => {
  const dir = project()
  await go(dir, 'agent', { check: 'true' })
  const ops = open(dir).events().filter(e => e.type === 'operation.result').map(e => e.payload)
  const done = ops.filter(o => o.outcome === 'completed')
  assert.ok(done.length >= 1)
  assert.ok(done.every(o => o.scope === 'embedded' && o.result.pass === true && o.result.trivial === true && o.result.admissible === false && /trivial/.test(o.result.inadmissibleBecause)))
})
