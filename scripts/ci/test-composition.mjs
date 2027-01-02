// Issue #6: what the input of a call to a model is made of, in the four organisations. Measuring must not change the text sent.
// Run: node --test scripts/ci/test-composition.mjs
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { authorise } from './core/home.mjs'
import { open } from '../../app/mission.mjs'
import { runMission } from './core/mission.mjs'
import { report } from '../../core/measures.mjs'
import { INPUT_CLASSES, composition, splitPrompt } from '../../core/composition.mjs'
import { createAgentAdapter } from '../../adapters/agent.mjs'
import { fakeBackend } from '../../adapters/backends/fake.mjs'
import { confined } from '../../adapters/sandbox.mjs'
import { collect, collectHiveCalls } from './prompt-corpus.mjs'

const MODES = ['agent', 'subagents', 'squad', 'hive']
const root = fileURLToPath(new URL('../..', import.meta.url))
const empty = { read: [], files: [], summary: 'done', lesson: '', blocked: '', tasks: [] }

test('the text sent is the text it always was: the prompts of the four organisations equal those of the version before the measure', { skip: !confined() }, async () => {
  const before = JSON.parse(readFileSync(new URL('./fixtures/prompts-before-composition.json', import.meta.url), 'utf8'))
  const now = await collect(root)
  assert.deepEqual(Object.keys(now), MODES)
  for (const mode of MODES) {
    assert.ok(now[mode].length >= 1, mode)
    // HIVE decides on the clock (see docs/tests-instables.md): under load it may make fewer requests. Every request it makes must still be one of the version before; the other modes are compared whole.
    if (mode === 'hive') now[mode].forEach((prompt, i) => assert.ok(before[mode].includes(prompt), `${mode}: request ${i} is one of the requests of the version before`))
    else {
      assert.equal(now[mode].length, before[mode].length, `${mode}: as many requests`)
      now[mode].forEach((prompt, i) => assert.equal(prompt, before[mode][i], `${mode}: request ${i}`))
    }
  }
})

test('HIVE, same input: the prompts it hands out keep their order and their text exactly (no clock involved: the calls are written out)', { skip: !confined() }, async () => {
  const before = JSON.parse(readFileSync(new URL('./fixtures/prompts-hive-calls-before-composition.json', import.meta.url), 'utf8'))
  const now = await collectHiveCalls(root)
  assert.equal(now.length, before.length)
  now.forEach((prompt, i) => assert.equal(prompt, before[i], `request ${i}`))
  assert.equal(new Set(now).size, now.length, 'five different calls give five different prompts')
})

const project = () => { const dir = mkdtempSync(join(tmpdir(), 'myrmind-comp-')); writeFileSync(join(dir, 'sum.sh'), 'echo $(( $1 - $2 ))\n'); authorise(dir); return dir }
const model = () => {
  let delivered = 0
  return ({ schema }) => {
    if (schema.properties.verdict) return { read: [], verdict: 'pass', reasons: 'ok' }
    if (schema.properties.text) return { read: [], text: 'ok' }
    if (!schema.properties.files) return { read: [], tasks: [{ task: 'fix', title: 'fix sum', writeSet: ['sum.sh'], deps: [] }] }
    delivered++
    return { ...empty, files: [{ path: 'sum.sh', content: delivered === 1 ? 'echo $(( $1 * $2 ))\n' : 'echo $(( $1 + $2 ))\n' }] }
  }
}

for (const mode of MODES) {
  test(`${mode}: every call to a model carries its composition, the blocks add up to the prompt, and nothing is counted twice`, { skip: !confined() }, async () => {
    const dir = project()
    await runMission({ workspace: dir, mode, objective: 'make sum.sh add', test: '[ "$(sh sum.sh 2 3)" = 5 ]', accesses: [{ id: 'a', backend: 'fake', model: 'none', answer: model() }] })
    const events = open(dir).events()
    const r = report(events)
    const c = r.inputComposition
    assert.equal(c.composed, r.modelCalls, 'every call through the adapter has one')
    assert.equal(c.unavailable, 0)
    // exact, call by call: the blocks and their separators ARE the prompt
    for (const e of events.filter(e => e.type === 'activation.finished' && e.payload.usage?.composition)) {
      const k = e.payload.usage.composition
      assert.equal(Object.values(k.chars).reduce((a, b) => a + b, 0) + k.separators, k.total, 'blocks + separators = the whole')
      assert.equal(k.total, e.payload.usage.promptChars, 'and the whole is the prompt the client was given')
      assert.deepEqual(Object.keys(k.chars), INPUT_CLASSES)
    }
    assert.equal(INPUT_CLASSES.reduce((n, k) => n + c.classes[k].chars, 0) + c.separators, c.chars)
    for (const k of ['engine', 'objective', 'code']) assert.ok(c.classes[k].chars > 0, `${mode}: ${k}`)
    assert.ok(c.classes.history.chars > 0, `${mode}: the repair carried what the check said`)
    assert.equal(c.classes.unattributed.chars, 0, 'every block was told apart')
    // the same breakdown in every organisation, by cost category too, and the categories add up to the whole
    assert.ok(c.byCostCategory.repairs.composed >= 1)
    assert.equal(Object.values(c.byCostCategory).reduce((n, x) => n + x.chars, 0), c.chars, 'a block belongs to one category: no double count')
    assert.equal(Object.values(c.byCostCategory).reduce((n, x) => n + x.composed, 0), c.composed)
    // the context packet's own estimate agrees with its blocks
    assert.ok(c.contextAgrees.compared >= 1)
    assert.equal(c.contextAgrees.equal, c.contextAgrees.compared)
    // what remains of the measured input is stated as what remains: here the stand-in measures chars / 4 per request, so only rounding is left
    for (const e of Object.values(c.byEncoding)) {
      assert.equal(e.measuredInput.missing, 0)
      assert.ok(Math.abs(e.remainder) <= c.requests.attempts, `${mode}: remainder ${e.remainder}`)
    }
    // what was sent in all reconciles by class, and what was sent again is what exceeds one copy of the final prompts
    assert.equal(INPUT_CLASSES.reduce((n, k) => n + c.sent.byClass[k].sent, 0) + c.sent.separators, c.sent.chars)
    assert.equal(INPUT_CLASSES.reduce((n, k) => n + c.sent.byClass[k].resent, 0) + c.sent.resent.separators, c.sent.resent.chars)
    assert.equal(c.sent.chars, c.chars + c.sent.resent.chars)
    for (const e of events.filter(e => e.type === 'activation.finished' && e.payload.usage?.composition)) assert.equal(e.payload.usage.composition.requests, e.payload.usage.composition.answered, 'every attempt of these calls was answered')
  })
}

/** One call to the adapter, with a client that does what the script says; returns what the adapter said and the composition it journaled. */
async function ask(script, { action = 'produce', resume = false, session = null, prompt = 'Objective: o', parts = [{ name: 'objective', chars: 12 }], sessions = new Map() } = {}) {
  const dir = project()
  const seen = []
  let n = 0
  const backend = { resume, ask: async o => { seen.push({ prompt: o.prompt, session: o.session }); return script(++n, o) } }
  const adapter = createAgentAdapter({ workspace: dir, sessions, backends: { x: backend } })
  adapter.start({ activation: 'a1', agent: 'solo', task: 't', action, kind: 'cognitive', model: 'x', prompt, promptParts: parts, writeSet: ['sum.sh'], revision: 1, configuration: { group: 'x', modality: 'managed' }, ...(session ? { session } : {}) })
  let done = null
  while (!done) done = await adapter.next(Date.now() + 1000)
  return { done, seen, k: done.usage?.composition }
}
const reply = (value, usage = { source: 'measured', input: 100, output: 5 }) => ({ text: JSON.stringify(value), raw: '', usage })

test('several rounds of reading: every request is counted, the final prompt is told apart from the volume sent, and what is sent again is told by class', { skip: !confined() }, async () => {
  const { done, seen, k } = await ask(n => reply(n < 3 ? { ...empty, read: ['sum.sh'] } : empty))
  assert.equal(seen.length, 3)
  assert.deepEqual([k.requests, k.answered, k.declared], [3, 3, 3])
  assert.deepEqual(seen.map(x => x.prompt.length), [seen[0].prompt.length, seen[1].prompt.length, k.total], 'the last request is the final prompt')
  assert.equal(k.sentChars, seen.reduce((n, x) => n + x.prompt.length, 0), 'what was sent in all, exactly')
  assert.equal(k.resentChars, k.sentChars - k.total)
  assert.equal(INPUT_CLASSES.reduce((n, c) => n + k.sentByClass[c], 0) + k.sentSeparators, k.sentChars, 'by class + separators = what was sent')
  assert.equal(INPUT_CLASSES.reduce((n, c) => n + k.resentByClass[c], 0) + k.resentSeparators, k.resentChars, 'and so for what was sent again')
  assert.ok(k.resentByClass.engine > 0 && k.resentByClass.objective > 0, 'the instructions and the objective travelled again each time')
  assert.ok(k.resentByClass.code > 0, 'and so did the files, with the ones asked for in between')
  const last = seen[2].prompt.slice(seen[2].prompt.lastIndexOf('This was your last reading'))   // said in the last request only
  assert.equal(k.sentByClass.engine, (k.chars.engine - last.length) * 3 + last.length, 'the engine block went in the three requests')
  assert.ok(k.chars.code > seen[0].prompt.length - k.chars.engine - k.chars.objective, 'the final prompt holds the files asked for')
  assert.equal(done.status, 'ok')
})

test('a call that fails is an attempt that was not answered: it is counted, and its reception is not claimed', { skip: !confined() }, async () => {
  const { done, k } = await ask(() => { throw Object.assign(new Error('network down'), { usage: { source: 'measured', output: 0 } }) })
  assert.equal(done.status, 'error')
  assert.deepEqual([k.requests, k.answered, k.declared], [1, 0, 0])
  assert.ok(k.unconfirmedChars > 0 && k.unconfirmedChars === k.sentChars, 'sent, not confirmed')
  const r = report([{ seq: 1, at: 1, type: 'mission.created', mission: 'm', payload: { params: { resources: [{ id: 'x', encoding: 'enc-x' }] } } },
    { seq: 2, at: 2, type: 'activation.started', mission: 'm', payload: { activation: 'a1', agent: 'x', task: 't', revision: 1, action: 'produce', kind: 'cognitive', model: 'x', estimate: 1 } },
    { seq: 3, at: 3, type: 'activation.finished', mission: 'm', payload: { activation: 'a1', outcome: 'error', usage: done.usage } }]).inputComposition
  assert.equal(r.requests.unconfirmed, 1)
  assert.equal(r.byEncoding['enc-x'].remainder, null, 'nothing declared: the gap is unknown, not zero')
  assert.equal(r.byEncoding['enc-x'].measuredInput.value, null)
})

test('a session lost on the client, then a new request: both requests are attempts, the first one unanswered', { skip: !confined() }, async () => {
  const sessions = new Map([['s1', 'thread-old']])
  const { done, seen, k } = await ask((n) => { if (n === 1) throw new Error('no conversation found with id thread-old'); return reply(empty) }, { resume: true, session: { id: 's1', resume: true }, sessions })
  assert.equal(done.status, 'ok')
  assert.equal(seen.length, 2)
  assert.deepEqual(seen.map(x => x.session?.resume), [true, false], 'the second request starts again, with everything in the prompt')
  assert.deepEqual([k.requests, k.answered, k.declared], [2, 1, 1])
  assert.equal(k.sentChars, 2 * k.total, 'the same prompt was sent twice')
  assert.equal(k.resentChars, k.total)
  assert.equal(k.unconfirmedChars, k.total)
  assert.equal(sessions.has('s1'), false)
})

test('a partial measure stays partial: when only some requests of an activation declare their input, the sum is not taken for the whole', { skip: !confined() }, async () => {
  const { k, done } = await ask(n => n === 1 ? reply({ ...empty, read: ['sum.sh'] }, { source: 'measured', input: 100, output: 5 }) : reply(empty, { source: 'measured', output: 5 }))
  assert.deepEqual([k.requests, k.answered, k.declared], [2, 2, 1])
  assert.equal(done.usage.input, 100, 'the usage the client gave is kept as it is')
  let t = 0
  const e = (type, payload) => ({ seq: ++t, at: 1000 + t, type, mission: 'm', payload })
  const r = report([e('mission.created', { params: { resources: [{ id: 'x', encoding: 'enc-x' }] } }),
    e('activation.started', { activation: 'a1', agent: 'x', task: 't', revision: 1, action: 'produce', kind: 'cognitive', model: 'x', estimate: 1 }),
    e('activation.finished', { activation: 'a1', outcome: 'ok', usage: done.usage })]).inputComposition
  const enc = r.byEncoding['enc-x']
  assert.equal(enc.measuredInput.value, null, 'incomplete: unknown as a whole')
  assert.equal(enc.measuredInput.known, 100, 'what was declared is kept')
  assert.equal(enc.measuredInput.partial, 1, 'and the partial call is told')
  assert.equal(enc.remainder, null)
})

/** A composition made by hand: its encoding, the characters of each block, the number of requests and how many of them declared their input. */
const hand = ({ engine = 400, code = 160, requests = 1, declared = requests }) => composition([['engine', 'a'.repeat(engine)], ['objective', 'b'.repeat(40)], ['code', 'c'.repeat(code)]],
  Array.from({ length: requests }, (_, i) => ({ pieces: 3, chars: engine + 40 + code + 4, answered: true, declared: i < declared })))

test('tokens are never added across tokenizers: declared input, provider context and the gap are one figure per encoding, also by category and for older journals', () => {
  let t = 0
  const e = (type, payload) => ({ seq: ++t, at: 1000 + t, type, mission: 'm', payload })
  const call = (activation, model, action, revision, usage) => [e('activation.started', { activation, agent: 'x', task: 't', revision, action, kind: 'cognitive', model, estimate: 1 }), e('activation.finished', { activation, outcome: 'ok', usage })]
  const journal = [e('mission.created', { params: { resources: [{ id: 'a', encoding: 'enc-a' }, { id: 'b', encoding: 'enc-b' }] } }),
    ...call('c1', 'a', 'produce', 1, { source: 'measured', input: 1000, output: 10, providerContext: 7, composition: hand({}) }),
    ...call('c2', 'b', 'produce', 1, { source: 'measured', input: 3000, output: 10, providerContext: 70, composition: hand({ engine: 800 }) }),
    ...call('c3', 'b', 'produce', 2, { source: 'measured', input: 2000, output: 10, composition: hand({ engine: 800 }) }),
    ...call('c4', 'a', 'verify', 1, { source: 'measured', output: 10, composition: hand({}) }), // no input declared
    ...call('c5', 'a', 'produce', 1, { source: 'measured', input: 900, output: 10, promptChars: 2000 }), // an older journal: the length of the prompt only
    ...call('c6', 'b', 'produce', 1, { source: 'measured', input: 5000, output: 10, promptChars: 4000 })]
  const r = report(journal).inputComposition
  assert.deepEqual(Object.keys(r.byEncoding).sort(), ['enc-a', 'enc-b'])
  assert.equal(r.byEncoding['enc-b'].measuredInput.value, 5000, 'enc-b: 3000 + 2000, never with the other tokenizer')
  assert.equal(r.byEncoding['enc-a'].measuredInput.value, null, 'enc-a: one call declared nothing: unknown')
  assert.equal(r.byEncoding['enc-a'].measuredInput.known, 1000)
  assert.equal(r.byEncoding['enc-a'].remainder, null, 'unknown, not zero')
  assert.equal(r.byEncoding['enc-b'].remainder, 5000 - Math.ceil((2 * (800 + 40 + 160 + 4)) / 4))
  assert.equal(r.byEncoding['enc-a'].providerContext.value, null, 'and so is the provider context of a call that did not say it')
  assert.equal(r.byEncoding['enc-b'].providerContext.known, 70)
  assert.equal(r.chars, 604 + 1004 + 1004 + 604)
  // by category
  assert.equal(r.byCostCategory.repairs.byEncoding['enc-b'].measuredInput.value, 2000)
  assert.equal(r.byCostCategory.production.byEncoding['enc-b'].measuredInput.value, 3000)
  assert.deepEqual(Object.keys(r.byCostCategory.production.byEncoding).sort(), ['enc-a', 'enc-b'])
  assert.equal(r.byCostCategory.verification.byEncoding['enc-a'].measuredInput.value, null)
  // older journals, which only know the length of the final prompt: one figure per encoding, the gap only valid for one request each, and said so
  const old = r.totalOnly
  assert.equal(old.calls, 2)
  assert.equal(old.byEncoding['enc-a'].measuredInput.value, 900)
  assert.equal(old.byEncoding['enc-a'].remainderIfOneRequestEach, 900 - 500)
  assert.equal(old.byEncoding['enc-b'].remainderIfOneRequestEach, 5000 - 1000)
  assert.match(old.note, /not known/)
  assert.match(old.note, /equal lengths do not mean equal texts/)
  assert.equal('remainder' in old, false, 'no single remainder across tokenizers')
  // with no composition at all: nothing is invented
  const bare = report([journal[0], ...call('z1', 'a', 'produce', 1, { source: 'measured', output: 1 })]).inputComposition
  assert.equal(bare.composed, 0)
  assert.deepEqual(bare.byEncoding, {}, 'no composition: no encoding figure, so no remainder of zero')
  assert.equal(bare.classes.engine.chars, 0)
})

test('a prompt that cannot be split by what the runtime said stays one block, unattributed: it is never guessed', () => {
  assert.deepEqual(splitPrompt({ prompt: 'Objective: o\n\nTask t', promptParts: [{ name: 'objective', chars: 12 }, { name: 'task', chars: 6 }] }), [['objective', 'Objective: o'], ['task', 'Task t']])
  assert.deepEqual(splitPrompt({ prompt: 'Objective: o\n\nTask t', promptParts: [{ name: 'objective', chars: 99 }] }), [['unattributed', 'Objective: o\n\nTask t']])
  assert.deepEqual(splitPrompt({ prompt: 'x' }), [['unattributed', 'x']])
  assert.deepEqual(splitPrompt({}), [])
})
