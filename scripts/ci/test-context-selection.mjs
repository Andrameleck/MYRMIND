// The code a call shows, by the information need of the action (issue #29, mechanism `selection`): the table of needs, the conservative policy, the reading that gives everything back,
// the four organisations, the independence from the order of the blocks, and the measures. No model, no network.
// Run: node --test scripts/ci/test-context-selection.mjs
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { authorise } from './core/home.mjs'
import { open } from '../../app/mission.mjs'
import { runMission } from './core/mission.mjs'
import { NEEDS, decide, manifest, MIN_CODE_CHARS } from '../../core/context-selection.mjs'
import { contextSelection, report } from '../../core/measures.mjs'
import { createAgentAdapter } from '../../adapters/agent.mjs'
import { fakeBackend } from '../../adapters/backends/fake.mjs'
import { confined } from '../../adapters/sandbox.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const MODES = ['agent', 'subagents', 'squad', 'hive']
const empty = { read: [], files: [], summary: 'done', lesson: '', blocked: '', tasks: [] }
const lines = prompt => prompt.split('\n').filter(Boolean).sort()

// ---------------------------------------------------------------- the table of needs

test('the table of needs covers every action of the engine, and an action that judges or changes code always has it', () => {
  const source = readFileSync(join(here, '..', '..', 'core', 'activations.mjs'), 'utf8')
  const actions = [...source.match(/const ACTIONS = \[([^\]]*)\]/)[1].matchAll(/'([a-z]+)'/g)].map(m => m[1])
  assert.deepEqual(Object.keys(NEEDS).sort(), [...actions].sort(), 'one line per action, none forgotten, none invented')
  for (const a of ['produce', 'repair', 'explore', 'verify', 'discuss']) assert.equal(NEEDS[a].code, 'full', `${a} keeps the code`)
  assert.deepEqual(Object.entries(NEEDS).filter(([, n]) => n.code === 'on-demand').map(([a]) => a), ['reply'], 'only the reply is a candidate in this first policy')
  for (const n of Object.values(NEEDS)) assert.ok(n.why.length > 10)
})

// ---------------------------------------------------------------- the decision

const files = [{ name: 'src/a.js', chars: 15000 }, { name: 'src/b.js', chars: 15000 }]
const messages = text => [['objective', 'Objective: make it work'], ['task', 'Task t1 (revision 1): parser'], ['messages', text]]
const ask = (over = {}) => decide({ action: 'reply', hasTask: true, pieces: messages('Messages to you:\n- peer-2 REQUEST: how long do you expect the task to take?'), files, ...over })

test('the decision: the code is withheld only for a reply, with a task, enough code and a request that points at nothing in it', () => {
  assert.deepEqual(ask(), { reduce: true, reason: 'answer-from-task-and-wiki', shownChars: 30000 })
  for (const [why, over, reason] of [
    ['an action that judges', { action: 'verify' }, 'action-needs-code'],
    ['an action that produces', { action: 'produce' }, 'action-needs-code'],
    ['an action that repairs', { action: 'repair' }, 'action-needs-code'],
    ['no task', { hasTask: false }, 'no-task-code'],
    ['an action with no task code at all', { action: 'split' }, 'no-task-code'],
    ['little code', { files: [{ name: 'a.js', chars: MIN_CODE_CHARS - 1 }] }, 'small-code'],
    ['no message found', { pieces: [['objective', 'Objective: o']] }, 'no-request-found'],
    ['an empty message', { pieces: messages('  ') }, 'no-request-found'],
    ['a path in the request', { pieces: messages('Please explain src/a.js') }, 'request-names-a-file'],
    ['a base name in the request', { pieces: messages('what does b.js do') }, 'request-names-a-file'],
    ['a file-like word', { pieces: messages('see parser.py please') }, 'request-points-at-code'],
    ['a code fence', { pieces: messages('look: ```x```') }, 'request-points-at-code'],
    ['a line number', { pieces: messages('line 12 looks wrong') }, 'request-points-at-code'],
    ['the word error', { pieces: messages('there is an error somewhere') }, 'request-points-at-code'],
    ['an unknown action', { action: 'dance' }, 'unknown-action'],
  ]) assert.deepEqual([ask(over).reduce, ask(over).reason], [false, reason], `${why}: the whole context`)
})

test('the decision is the same whoever runs it: it reads the action and the call, never the organisation, the provider or the model', () => {
  const calls = [
    { action: 'reply', hasTask: true, pieces: messages('Messages to you:\n- worker-1 REQUEST: when will you be done?'), files },   // DELEGATION: the orchestrator answers a blocked sub-agent
    { action: 'reply', hasTask: true, pieces: messages('Messages to you:\n- peer-2 REQUEST: when will you be done?'), files },       // TEAM: a member answers a member
    { action: 'reply', hasTask: true, pieces: messages('Messages to you:\n- peer-3 REQUEST: when will you be done?'), files },       // HIVE: a peer helps
  ]
  assert.equal(new Set(calls.map(c => JSON.stringify(decide(c)))).size, 1)
  assert.ok(!/delegation|team|hive|solo|codex|claude|openai|gpt/i.test(readFileSync(join(here, '..', '..', 'core', 'context-selection.mjs'), 'utf8').replace(/\/\/.*$/gm, '').replace(/'[^']*'/g, '')), 'no organisation and no provider named in the code of the decision')
})

// ---------------------------------------------------------------- the adapter

/** A reply call over a workspace with 4 files of 12 000 characters, in the given modes. `answers` are the model's answers in order (the last one repeats). */
async function replyCall({ selection, order, action = 'reply', request = 'Messages to you:\n- peer-2 REQUEST: how long do you expect the task to take?', answers = [{ ...empty, text: 'about an hour' }] }) {
  const dir = mkdtempSync(join(tmpdir(), 'myrmind-select-'))
  const names = ['z.js', 'b.js', 'm.js', 'a.js']   // the historical order of the write set: not alphabetical
  for (const n of names) writeFileSync(join(dir, n), `// ${n}\n${'const x = 1\n'.repeat(1000)}`)
  const prompts = []
  const adapter = createAgentAdapter({ workspace: dir, backends: { x: fakeBackend({ answer: ({ prompt }) => { prompts.push(prompt.split(dir).join('<workspace>')); return answers[Math.min(prompts.length - 1, answers.length - 1)] }, usage: round => ({ input: 100 * round, output: 10, source: 'measured' }) }) } })
  const sections = [['objective', 'Objective: make it work'], ['task', 'Task t1 (revision 1): parser'], ['messages', request]]
  adapter.start({ activation: 'sel-1', agent: 'peer-1', kind: 'cognitive', model: 'x', action, task: 't1', revision: 1, brief: 'You are peer-1.', thread: 'th', writeSet: names, configuration: { group: 'x', modality: 'managed' },
    prompt: sections.map(([, t]) => t).join('\n\n'), promptParts: sections.map(([name, t]) => ({ name, chars: t.length })), ...(selection ? { contextSelection: selection } : {}), ...(order ? { contextOrder: order } : {}) })
  let done = null
  while (!done) done = await adapter.next(Date.now() + 1000)
  return { prompts, usage: done.usage, status: done.status, output: done.output }
}
const hasCode = prompt => (prompt.match(/const x = 1/g) ?? []).length

test('off sends the code; observe sends the same text and writes down what on would do; on withholds the code and lists the files with their sizes', async () => {
  const off = await replyCall({})
  const observed = await replyCall({ selection: 'observe' })
  const on = await replyCall({ selection: 'on' })
  assert.equal(off.usage.selection, undefined, 'off: nothing journaled')
  assert.equal(hasCode(off.prompts[0]), 4000)
  assert.equal(observed.prompts[0], off.prompts[0], 'observe: the very text of off')
  assert.equal(observed.usage.selection.decision, 'reduce')
  assert.equal(observed.usage.selection.applied, false)
  assert.equal(observed.usage.selection.withheldChars, on.usage.selection.withheldChars, 'what observe predicted is what on withheld')
  assert.equal(hasCode(on.prompts[0]), 0, 'on: no code')
  assert.equal(on.usage.selection.applied, true)
  for (const n of ['z.js', 'b.js', 'm.js', 'a.js']) assert.match(on.prompts[0], new RegExp(`${n} \\(\\d+ characters\\)`), `${n} is listed with its size`)
  assert.match(on.prompts[0], /put its path in "read"/, 'how to ask for it is said')
  assert.ok(on.prompts[0].length < off.prompts[0].length - 40000, 'the volume falls by the code')
  assert.equal(on.prompts.length, 1, 'no added call when no reading is asked')
  // What is kept, line for line: everything but the code of the files.
  const kept = new Set(lines(on.prompts[0]))
  for (const l of lines(off.prompts[0]).filter(l => !l.includes('const x = 1') && !/^\/\/ [a-z]\.js$|^--- [a-z]\.js$/.test(l))) assert.ok(kept.has(l), `kept: ${l.slice(0, 80)}`)
})

test('what the call keeps: the instructions, the objective, the task, the request and the list of the project files', async () => {
  const off = await replyCall({})
  const on = await replyCall({ selection: 'on' })
  for (const must of ['Objective: make it work', 'Task t1 (revision 1): parser', 'how long do you expect the task to take?', 'Answer the request in your messages', 'Files of the project:', 'put their paths in "read"', 'You are peer-1.']) {
    assert.ok(off.prompts[0].includes(must) && on.prompts[0].includes(must), must)
  }
})

test('the first reading of a call that had its code withheld gives all of it back, with what was asked: one turn added, never two, and the context is then the historical one', async () => {
  const off = await replyCall({})
  const on = await replyCall({ selection: 'on', answers: [{ ...empty, read: ['a.js'] }, { ...empty, text: 'ok' }] })
  assert.equal(on.prompts.length, 2, 'one reading turn')
  assert.equal(hasCode(on.prompts[1]), 4000, 'every file is back, once, in the historical order')
  const back = on.prompts[1].slice(on.prompts[1].indexOf('The files you asked for:'))
  for (const n of ['z.js', 'b.js', 'm.js', 'a.js']) assert.ok(back.includes(`--- ${n}\n`), n)
  assert.ok(back.indexOf('--- z.js') < back.indexOf('--- b.js') && back.indexOf('--- b.js') < back.indexOf('--- m.js'), 'historical order')
  assert.equal(on.usage.selection.readAsked, true)
  assert.equal(on.usage.selection.restored, true)
  assert.equal(on.usage.selection.rounds.length, 2)
  assert.ok(on.usage.selection.rounds[1].chars > on.usage.selection.rounds[0].chars + 40000, 'the turn carries the code again: it is counted')
  // A second request to read does not withhold anything again.
  const twice = await replyCall({ selection: 'on', answers: [{ ...empty, read: ['a.js'] }, { ...empty, read: ['z.js'] }, { ...empty, text: 'ok' }] })
  assert.equal(twice.usage.selection.restored, true)
  assert.equal(hasCode(twice.prompts[2]), hasCode(twice.prompts[1]), 'a file asked for again is not sent a second time: the code is in the call once')
  assert.match(twice.prompts[2], /--- z\.js\n\(already shown above\)/)
  const other = await replyCall({ selection: 'on', answers: [{ ...empty, read: ['a.js'] }, { ...empty, read: ['README.md'] }, { ...empty, text: 'ok' }] })
  assert.match(other.prompts[2], /--- README\.md\n\(no such file: it does not exist in the project\)/, 'a file that was not given is handled as always')
  assert.ok(off.prompts[0].length > 0)
})

test('in observe, a model that reads anyway is not counted as a reading caused by the mechanism: nothing was withheld', async () => {
  const observed = await replyCall({ selection: 'observe', answers: [{ ...empty, read: ['a.js'] }, { ...empty, text: 'ok' }] })
  assert.equal(observed.usage.selection.applied, false)
  assert.equal(observed.usage.selection.restored, false)
})

test('an action that judges or changes code keeps all of it in every mode, and the request of a message that names a file keeps it too', async () => {
  for (const action of ['verify', 'produce', 'repair', 'explore', 'discuss']) {
    const off = await replyCall({ action })
    const on = await replyCall({ action, selection: 'on' })
    assert.equal(on.prompts[0], off.prompts[0], `${action}: the same text with the mechanism on`)
    assert.equal(on.usage.selection.decision, 'full')
    assert.equal(on.usage.selection.applied, false)
  }
  const named = await replyCall({ selection: 'on', request: 'Messages to you:\n- peer-2 REQUEST: what does m.js do?' })
  assert.equal(hasCode(named.prompts[0]), 4000)
  assert.equal(named.usage.selection.reason, 'request-names-a-file')
})

test('the selection and the order of the blocks are independent: each alone, both, or none; the lines are the same whatever the order', async () => {
  const cell = async (selection, order) => replyCall({ selection, order })
  const [none, orderOnly, selOnly, both] = [await cell(undefined, undefined), await cell(undefined, 'on'), await cell('on', undefined), await cell('on', 'on')]
  assert.equal(orderOnly.usage.selection, undefined, 'the order alone does not select')
  assert.equal(orderOnly.prompts[0].length, none.prompts[0].length, 'the order alone does not change the volume')
  assert.equal(none.usage.order, undefined)
  assert.equal(selOnly.usage.order, undefined, 'the selection alone does not order')
  assert.ok(selOnly.prompts[0].length < none.prompts[0].length)
  assert.equal(both.prompts[0].length, selOnly.prompts[0].length, 'both: the volume of the selection')
  assert.deepEqual(lines(both.prompts[0]), lines(selOnly.prompts[0]), 'both: the lines of the selection, in the stable order')
  assert.equal(both.usage.order.applied, true)
  assert.equal(both.usage.selection.applied, true)
  // The list of the files is written the same way in both representations, so that the prediction of observe stays exact.
  const observeBoth = await cell('observe', 'observe')
  assert.equal(observeBoth.prompts[0], none.prompts[0], 'observe and observe: the historical text')
})

// ---------------------------------------------------------------- the four organisations

/** A mission with a stand-in model; the same code serves the four organisations. */
async function mission(mode, adaptive) {
  const dir = mkdtempSync(join(tmpdir(), 'myrmind-select-m-'))
  writeFileSync(join(dir, 'sum.sh'), 'echo $(( $1 - $2 ))\n')
  authorise(dir)
  let delivered = 0
  const answer = ({ schema }) => {
    if (schema.properties.verdict) return { read: [], verdict: 'pass', reasons: 'ok' }
    if (schema.properties.text) return { read: [], text: 'ok' }
    if (!schema.properties.files) return { read: [], tasks: [{ task: 'fix', title: 'fix sum', writeSet: ['sum.sh'], deps: [] }] }
    delivered++
    return { ...empty, files: [{ path: 'sum.sh', content: delivered === 1 ? 'echo $(( $1 * $2 ))\n' : 'echo $(( $1 + $2 ))\n' }] }
  }
  const result = await runMission({ workspace: dir, mission: `select-${mode}`, mode, objective: 'make sum.sh add', test: '[ "$(sh sum.sh 2 3)" = 5 ]', ...(adaptive ? { adaptive } : {}), accesses: [{ id: 'a', backend: 'fake', model: 'none', answer }] })
  const engine = open(dir)
  return { result, events: engine.events(), engine }
}

for (const mode of MODES) {
  test(`${mode}: off, observe and on are the same mission (small code: nothing is withheld); the decisions are journaled and the report keeps the measures apart`, { skip: !confined() }, async () => {
    const off = await mission(mode, undefined)
    const observed = await mission(mode, { selection: 'observe' })
    const on = await mission(mode, { selection: 'on' })
    try {
      const sig = r => JSON.stringify({ status: r.result.status, types: r.events.filter(e => !e.type.startsWith('recommendation.') && e.type !== 'efficiency.decision' && e.type !== 'operation.result').map(e => e.type) })
      // A hive decides on the wall clock: two runs of it are not comparable event for event (docs/tests-instables.md). Its equivalence is established on the calls themselves, above.
      if (mode !== 'hive') {
        assert.equal(sig(observed), sig(off), 'observe does not move the mission')
        assert.equal(sig(on), sig(off), 'small code: on does not move it either')
      }
      const calls = r => r.events.filter(e => e.type === 'activation.finished' && e.payload.usage?.selection)
      assert.equal(calls(off).length, 0, 'off: nothing journaled')
      assert.ok(calls(observed).length > 0 && calls(on).length > 0, 'the decisions are journaled')
      for (const c of [...calls(observed), ...calls(on)]) { assert.equal(c.payload.usage.selection.applied, false); assert.equal(c.payload.usage.selection.decision, 'full') }
      const recs = observed.events.filter(e => e.type === 'recommendation.recorded' && e.payload.mechanism === 'selection')
      assert.ok(recs.length > 0 && recs.every(e => e.payload.applied === false && e.payload.mode === 'observe' && e.payload.estimate.kind === 'theoretical'))
      assert.equal(on.events.some(e => e.type === 'recommendation.recorded' && e.payload.mechanism === 'selection'), false, 'on applies: it recommends nothing')
      const rep = report(observed.events)
      assert.ok(rep.contextSelection && rep.contextSelection.economy.claimed === false)
      assert.ok(rep.contextOrder, 'the measures of the order stay apart')
    } finally { for (const r of [off, observed, on]) r.engine.close() }
  })
}

// ---------------------------------------------------------------- the measures

test('the report counts the whole cost of reading: the turn that asks, the turn that carries the code again, and every round of the calls; it states no economy', () => {
  const sel = (over, rounds) => ({ usage: { selection: { mode: 'on', action: 'reply', decision: 'reduce', reason: 'answer-from-task-and-wiki', applied: true, minChars: 20000, shownChars: 30000, files: 2, withheldChars: 29000, readAsked: false, restored: false, rounds, ...over } } })
  const one = [{ chars: 1000, input: 300, output: 10, cacheRead: 0 }]
  const two = [{ chars: 1000, input: 300, output: 20, cacheRead: 0 }, { chars: 31000, input: 9000, output: 12, cacheRead: 100 }]
  const m = contextSelection([sel({}, one), sel({ readAsked: true, restored: true }, two), { usage: { input: 5 } }, sel({ mode: 'observe', applied: false, readAsked: false }, one)])
  assert.equal(m.calls, 3)
  assert.equal(m.withoutMeasure, 1)
  assert.deepEqual(m.byMode, { on: 2, observe: 1 })
  assert.deepEqual(m.threshold.minChars, [20000], 'the threshold used is in the report')
  assert.equal(m.applied.calls, 2)
  assert.equal(m.applied.readCalls, 1)
  assert.equal(m.applied.readRate, 0.5)
  assert.equal(m.applied.withheldChars, 58000)
  const w = r => r.input + 5 * r.output + 0.1 * r.cacheRead
  assert.deepEqual(m.applied.readCost.askTurns, { count: 1, chars: 1000, weightedTokens: w(two[0]) }, 'the turn that asks exists only because the code was withheld')
  assert.deepEqual(m.applied.readCost.carryingTurns, { count: 1, chars: 31000, weightedTokens: w(two[1]) }, 'the turn that carries the code again: its whole prompt')
  assert.equal(m.applied.readCost.allRoundsOfReadCalls.weightedTokens, w(two[0]) + w(two[1]))
  assert.equal(m.applied.allRoundsOfAppliedCalls.count, 3, 'every round of every applied call, to set against the same calls in off')
  assert.equal(m.applied.allRoundsOfAppliedCalls.weightedTokens, w(one[0]) + w(two[0]) + w(two[1]))
  assert.equal(m.observed.wouldWithholdCalls, 1)
  assert.equal(m.economy.claimed, false)
  const undeclared = contextSelection([sel({ readAsked: true }, [{ chars: 1, input: null, output: null, cacheRead: null }, { chars: 2, input: null, output: null, cacheRead: null }])])
  assert.equal(undeclared.applied.readCost.carryingTurns.weightedTokens, null, 'a turn the provider did not declare is not guessed')
  assert.equal(undeclared.applied.allRoundsOfAppliedCalls.weightedTokens, null)
  assert.equal(contextSelection([]).applied.readRate, null)
})

test('the threshold of the policy is journaled with each decision, and a code below it is never withheld', async () => {
  const on = await replyCall({ selection: 'on' })
  assert.equal(on.usage.selection.minChars, MIN_CODE_CHARS)
  assert.equal(MIN_CODE_CHARS, 20000)
  assert.equal(decide({ action: 'reply', hasTask: true, pieces: messages('how long?'), files: [{ name: 'a.js', chars: MIN_CODE_CHARS }] }).reduce, true, 'at the threshold: withheld')
  assert.equal(decide({ action: 'reply', hasTask: true, pieces: messages('how long?'), files: [{ name: 'a.js', chars: MIN_CODE_CHARS - 1 }] }).reduce, false, 'under it: the whole context')
})

test('the historical gap of `split`: it carries no code of its own, and what the journals show (30 000 to 51 000 characters) is the turn of reading the model asks for', async () => {
  // The split of a delegation has no task: the call below is the same without one. The model asks to read the project, and the second request carries the code.
  const dir = mkdtempSync(join(tmpdir(), 'myrmind-split-'))
  for (const n of ['a.js', 'b.js', 'c.js']) writeFileSync(join(dir, n), `// ${n}\n${'const x = 1\n'.repeat(1500)}`)
  const prompts = []
  const adapter = createAgentAdapter({ workspace: dir, backends: { x: fakeBackend({ answer: ({ prompt }) => { prompts.push(prompt.length); return prompts.length === 1 ? { ...empty, read: ['a.js', 'b.js', 'c.js'] } : { ...empty, tasks: [] } } }) } })
  adapter.start({ activation: 'split-1', agent: 'orch', kind: 'cognitive', model: 'x', action: 'split', revision: 1, brief: 'Task t was refused 3 times as it stands.\nFiles it may write: a.js', thread: 'split-t', writeSet: [], configuration: { group: 'x', modality: 'managed' }, prompt: 'Objective: o', promptParts: [{ name: 'objective', chars: 12 }] })
  let done = null
  while (!done) done = await adapter.next(Date.now() + 1000)
  assert.equal(prompts.length, 2, 'two requests')
  assert.ok(prompts[0] < 5000 && prompts[1] > 40000, 'a split has no task, so no code is shown with it: the first request is small; the second carries the code the model asked for')
  assert.equal(done.usage.promptChars, prompts[1], 'the journal keeps the length of the LAST request: that is the 30 000 to 51 000 characters seen in the journals of the benchmark')
})

test('manifest: the files and their sizes, nothing of their content', () => {
  const text = manifest([{ name: 'a.js', chars: 12 }, { name: 'b.js', chars: 3 }])
  assert.match(text, /a\.js \(12 characters\)\nb\.js \(3 characters\)/)
})
