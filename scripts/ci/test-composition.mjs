// Issue #6: what the input of a call to a model is made of, in the four organisations. Measuring must not change the text sent.
// Run: node --test scripts/ci/test-composition.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { authorise } from './core/home.mjs'
import { runMission, open } from '../../app/mission.mjs'
import { report } from '../../core/measures.mjs'
import { INPUT_CLASSES, composition, splitPrompt } from '../../core/composition.mjs'
import { createAgentAdapter } from '../../adapters/agent.mjs'
import { fakeBackend } from '../../adapters/backends/fake.mjs'
import { confined } from '../../adapters/sandbox.mjs'
import { collect } from './prompt-corpus.mjs'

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
    assert.equal(c.measuredInput.missing, 0)
    assert.ok(Math.abs(c.remainder) <= c.requests, `${mode}: remainder ${c.remainder}`)
  })
}

test('a client asked for files sees the prompt again: requests and re-sent characters are told, and are not new content', { skip: !confined() }, async () => {
  const dir = project()
  let asked = 0
  const lengths = []
  const adapter = createAgentAdapter({ workspace: dir, backends: { x: fakeBackend({ answer: o => { lengths.push(o.prompt.length); return ++asked === 1 ? { ...empty, read: ['sum.sh'] } : empty } }) } })
  adapter.start({ activation: 'a1', agent: 'solo', task: 't', action: 'produce', kind: 'cognitive', model: 'x', prompt: 'Objective: o', writeSet: ['sum.sh'], revision: 1, configuration: { group: 'x', modality: 'managed' } })
  let done = null
  while (!done) done = await adapter.next(Date.now() + 1000)
  const k = done.usage.composition
  assert.equal(k.requests, 2)
  assert.equal(k.sentChars, k.total + k.resentChars)
  assert.deepEqual(lengths, [lengths[0], k.total], 'the second request is the whole prompt, with the files')
  assert.equal(k.resentChars, lengths[0], 'what was sent twice is the first request, exactly')
  assert.ok(k.chars.code > 0)
})

test('what cannot be told stays unavailable: no composition is invented, the measured input is kept apart, an unknown stays unknown', () => {
  let t = 0
  const e = (type, payload) => ({ seq: ++t, at: 1000 + t, type, mission: 'm', payload })
  const call = (activation, usage) => [e('activation.started', { activation, agent: 'x', task: 't', revision: 1, action: 'produce', kind: 'cognitive', model: 'a', estimate: 1 }), e('activation.finished', { activation, outcome: 'ok', usage })]
  const known = composition([['engine', 'a'.repeat(400)], ['objective', 'b'.repeat(40)], ['code', 'c'.repeat(160)]], [606])
  const r = report([e('mission.created', { params: { resources: [{ id: 'a', encoding: 'enc' }] } }),
    ...call('c1', { source: 'measured', input: 12129, output: 10, providerContext: 7, composition: known }),
    ...call('c2', { source: 'measured', input: 500, output: 5 }), // a client that does not go through the adapter: no composition
    ...call('c3', null)]).inputComposition
  assert.equal(r.calls, 3)
  assert.equal(r.composed, 1)
  assert.equal(r.unavailable, 2, 'the calls without composition are counted apart')
  assert.equal(r.classes.engine.chars, 400)
  assert.equal(r.classes.engine.tokens, 100, 'tokens are the estimate chars / 4')
  assert.equal(r.separators, 4)
  assert.equal(r.chars, 604)
  assert.equal(r.measuredInput.value, 12129, 'measured input only of the calls whose composition is known')
  assert.equal(r.remainder, 12129 - 152, 'what is not MYRMIND\'s is one number, not a guess of its parts')
  assert.equal(r.providerContext.value, 7)
  const unknown = report([e('mission.created', { params: { resources: [{ id: 'a', encoding: 'enc' }] } }), ...call('c4', { source: 'measured', output: 5, composition: known })]).inputComposition
  assert.equal(unknown.measuredInput.value, null, 'no input measured: unknown')
  assert.equal(unknown.remainder, null, 'and so is the remainder, never zero')
})

test('a prompt that cannot be split by what the runtime said stays one block, unattributed: it is never guessed', () => {
  assert.deepEqual(splitPrompt({ prompt: 'Objective: o\n\nTask t', promptParts: [{ name: 'objective', chars: 12 }, { name: 'task', chars: 6 }] }), [['objective', 'Objective: o'], ['task', 'Task t']])
  assert.deepEqual(splitPrompt({ prompt: 'Objective: o\n\nTask t', promptParts: [{ name: 'objective', chars: 99 }] }), [['unattributed', 'Objective: o\n\nTask t']])
  assert.deepEqual(splitPrompt({ prompt: 'x' }), [['unattributed', 'x']])
  assert.deepEqual(splitPrompt({}), [])
})
