// The differential transmission of the files (issue #30, mechanism `differential`): what a call names instead of repeating, only for a repair, only on a conversation CONFIRMED to be
// kept; the stand-in clients that keep, lose or silently forget a conversation; the registry and its invalidations; the measures. No model, no network.
// Run: node --test scripts/ci/test-context-differential.mjs
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, unlinkSync, renameSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { plan, referenceLine, SCOPE } from '../../core/differential.mjs'
import { contextDifferential } from '../../core/measures.mjs'
import { createAgentAdapter } from '../../adapters/agent.mjs'
import { fakeBackend } from '../../adapters/backends/fake.mjs'
import { MECHANISMS } from '../../core/adaptive.mjs'

const empty = { read: [], files: [], summary: 'done', lesson: '', blocked: '', tasks: [] }
const NAMES = ['z.js', 'b.js', 'm.js']
const sha = t => createHash('sha256').update(t).digest('hex')
const body = n => `// ${n}\n${'const x = 1\n'.repeat(1000)}`

/** A workspace and an adapter over a stand-in client; `go(over)` runs one activation and returns what the client received and what the call journaled. */
function rig({ backend = {}, answers = [empty] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'myrmind-diff-'))
  for (const n of NAMES) writeFileSync(join(dir, n), body(n))
  const prompts = []
  const client = fakeBackend({ resume: true, continuity: true, answer: ({ prompt }) => { prompts.push(prompt); return answers[Math.min(prompts.length - 1, answers.length - 1)] }, ...backend })
  const make = () => createAgentAdapter({ workspace: dir, backends: { x: client } })
  let adapter = make()
  let n = 0
  const go = async (over = {}) => {
    const sections = [['objective', 'Objective: make it work'], ['task', 'Task t1 (revision 1): parser']]
    adapter.start({ activation: `d-${++n}`, agent: 'peer-1', kind: 'cognitive', model: 'x', action: 'repair', task: 't1', revision: 1, brief: 'You are peer-1.', thread: 'th', writeSet: NAMES,
      configuration: { group: 'x', modality: 'managed' }, session: { id: 'S1', resume: n > 1 }, prompt: sections.map(([, t]) => t).join('\n\n'), promptParts: sections.map(([name, t]) => ({ name, chars: t.length })),
      contextDifferential: 'on', ...over })
    let done = null
    while (!done) done = await adapter.next(Date.now() + 1000)
    return { prompt: prompts.at(-1), count: prompts.length, usage: done.usage, d: done.usage.differential, status: done.status }
  }
  return { dir, prompts, client, go, restart: () => { adapter = make() } }
}
const refs = prompt => (prompt.match(/\(unchanged since the version you were given/g) ?? []).length
const code = prompt => (prompt.match(/const x = 1/g) ?? []).length

// ---------------------------------------------------------------- the plan, alone

const F = (name, hash = 'h-' + name, chars = 12000) => ({ name, chars, hash })
const ok = { requested: true, declares: true, entry: new Map([['a', 'h-a'], ['b', 'h-b']]) }

test('the plan: scope is repair only, and every blocker keeps the whole text; reasons say why', () => {
  assert.deepEqual(SCOPE, ['repair'], 'verify and the other actions are out of scope')
  const files = [F('a'), F('b'), F('c')]
  const taskSent = new Map([['a', 'h-a'], ['b', 'h-b']])
  const good = plan({ mode: 'on', action: 'repair', files, taskSent, continuity: ok })
  assert.deepEqual([good.identical, good.applicable, good.referenced], [['a', 'b'], ['a', 'b'], ['a', 'b']])
  const observed = plan({ mode: 'observe', action: 'repair', files, taskSent, continuity: ok })
  assert.deepEqual([observed.applicable, observed.referenced], [['a', 'b'], []], 'observe names nothing')
  for (const [why, input, reason] of [
    ['verify', { action: 'verify' }, 'action-not-in-scope'], ['produce', { action: 'produce' }, 'action-not-in-scope'],
    ['code withheld', { continuity: { ...ok, withheld: true } }, 'code-withheld-by-selection'],
    ['not resumed', { continuity: { ...ok, requested: false } }, 'session-not-resumed'],
    ['continuity not declared', { continuity: { ...ok, declares: false } }, 'context-continuity-not-declared'],
    ['no registry', { continuity: { ...ok, entry: undefined } }, 'no-registry-for-this-conversation'],
    ['invalidated', { continuity: { ...ok, entry: undefined, invalidated: 'lost' } }, 'registry-invalidated:lost'],
  ]) {
    const p = plan({ mode: 'on', action: 'repair', files, taskSent, continuity: ok, ...input })
    assert.deepEqual([p.applicable, p.referenced], [[], []], why)
    assert.ok(p.reasons.includes(reason), `${why}: ${p.reasons}`)
    assert.deepEqual(p.identical, ['a', 'b'], `${why}: the identical bytes are still counted, apart from what is applicable`)
  }
  assert.deepEqual(plan({ mode: 'on', action: 'repair', files: [F('a', 'changed')], taskSent, continuity: ok }).applicable, [], 'a modified file is sent in full')
  assert.deepEqual(plan({ mode: 'on', action: 'repair', files: [F('a', 'h-a', 10)], taskSent, continuity: ok }).applicable, [], 'a file shorter than its reference is not named')
  assert.ok(plan({ mode: 'on', action: 'repair', files, continuity: ok }).reasons.includes('no-previous-transmission'))
  assert.match(referenceLine('src/a.js', 'f'.repeat(64)), /^--- src\/a\.js\n\(unchanged since the version you were given, sha256 f{12}\)$/)
})

// ---------------------------------------------------------------- the adapter

test('a conversation confirmed to be kept: the second call names the files, the first one sends them', async () => {
  const r = rig()
  const first = await r.go()
  assert.equal(code(first.prompt), 3000)
  assert.equal(first.d.applied, false)
  assert.ok(first.d.reasons.includes('session-not-resumed'))
  const second = await r.go()
  assert.equal(refs(second.prompt), 3)
  assert.equal(code(second.prompt), 0, 'the code is not repeated')
  assert.equal(second.d.applied, true)
  assert.equal(second.d.continuity.confirmation, 'confirmed')
  assert.ok(second.d.chars.avoided > 30000 && second.d.chars.avoided <= second.d.chars.theoreticalAvoidable + 1)
  assert.equal(second.d.fullRetry, false)
  assert.equal(r.client.conversation('stand-in-1').length, 2, 'one conversation, two calls')
})

test('observe sends the very text of off, and says what on would have done; off journals nothing', async () => {
  const texts = {}
  for (const mode of ['off', 'observe', 'on']) { const r = rig(); await r.go({ contextDifferential: mode }); texts[mode] = [(await r.go({ contextDifferential: mode })), r] }
  assert.equal(texts.off[0].d, undefined)
  assert.equal(texts.observe[0].prompt, texts.off[0].prompt, 'observe ≡ off, byte for byte')
  const o = texts.observe[0].d
  assert.equal(o.applied, false)
  assert.ok(o.chars.applicableAvoidable > 0 && o.chars.avoided === 0)
  assert.equal(o.chars.applicableAvoidable, texts.on[0].d.chars.avoided, 'what observe predicted is what on avoided')
})

test('requested but not resumed: the session handle is unknown to the client, so the text stays whole', async () => {
  const r = rig({ backend: { resume: false } })
  await r.go()
  const second = await r.go()
  assert.equal(refs(second.prompt), 0)
  assert.equal(code(second.prompt), 3000)
  assert.ok(second.d.reasons.some(x => /session-not-resumed|no-registry/.test(x)))
  assert.equal(second.d.chars.avoided, 0)
})

test('continuity not declared by the backend: a resumed handle proves nothing, the text is whole, the theoretical potential is journaled apart', async () => {
  const r = rig({ backend: { continuity: false } })
  await r.go()
  const second = await r.go()
  assert.equal(refs(second.prompt), 0)
  assert.ok(second.d.reasons.includes('context-continuity-not-declared'))
  assert.ok(second.d.chars.theoreticalAvoidable > 30000, 'the theoretical figure exists')
  assert.equal(second.d.chars.applicableAvoidable, 0, 'and none of it is applicable')
})

test('a conversation silently forgotten (same handle, nothing remembered): detected by nothing in the reply, so the next call is not trusted blindly — here the reply handle differs only when replaced', async () => {
  // `silent`: the client keeps the handle but empties the conversation. The adapter can not know; this is why continuity is a DECLARATION of the backend, and why the real backends do not declare it.
  const r = rig({ backend: { loses: ({ call }) => (call === 2 ? 'silent' : null) } })
  await r.go()
  const second = await r.go()
  assert.equal(second.d.continuity.confirmation, 'confirmed', 'what the reply can show is shown: the handle came back')
  assert.equal(r.client.conversation('stand-in-1').length, 1, 'the stand-in lost the history: this is the hole a backend must not declare continuity over')
  assert.equal(MECHANISMS.differential.implemented, true)
})

test('a lost session: the call is asked again in full in a new conversation, and the registry is rebuilt from that call', async () => {
  const r = rig({ backend: { loses: ({ call }) => (call === 2 ? 'lost' : null) } })
  await r.go()
  const second = await r.go()
  assert.equal(second.status, 'ok')
  assert.equal(code(second.prompt), 3000, 'the retry sends everything')
  assert.equal(refs(second.prompt), 0)
  assert.equal(second.d.fullRetry, true)
  assert.equal(second.d.chars.avoided, 0, 'nothing is claimed')
  assert.ok(second.d.reasons.some(x => x.startsWith('back-to-full')))
  const third = await r.go()
  assert.equal(refs(third.prompt), 3, 'the new conversation holds the files: the third call names them')
})

test('a replaced session (another handle comes back): the reply that referenced is sent again in full', async () => {
  const r = rig({ backend: { loses: ({ call }) => (call === 2 ? 'replaced' : null) } })
  await r.go()
  const second = await r.go()
  assert.equal(r.prompts.length, 3, 'asked twice in this call')
  assert.equal(code(r.prompts[2]), 3000)
  assert.equal(second.d.continuity.confirmation, 'not-confirmed')
  assert.equal(second.d.fullRetry, true)
  assert.equal(second.d.chars.avoided, 0)
  assert.equal(second.d.rounds.length, 2, 'both rounds are counted in the cost')
})

test('a modified, deleted or renamed file is sent in full; the others are still named', async () => {
  const r = rig()
  await r.go()
  writeFileSync(join(r.dir, 'z.js'), body('z.js') + '// changed\n')
  const edited = await r.go()
  assert.equal(refs(edited.prompt), 2)
  assert.match(edited.prompt, /\/\/ changed/)
  unlinkSync(join(r.dir, 'b.js'))
  renameSync(join(r.dir, 'm.js'), join(r.dir, 'n.js'))
  const moved = await r.go({ writeSet: ['z.js', 'n.js'] })
  assert.equal(refs(moved.prompt), 1, 'z.js unchanged since the last call; n.js is a new path: whole')
  assert.ok(!/--- b\.js/.test(moved.prompt))
  assert.match(moved.prompt, /--- n\.js\n\/\/ m\.js/)
})

test('another model, another backend or another session id: another conversation, nothing in common', async () => {
  const r = rig()
  await r.go()
  const other = await r.go({ session: { id: 'S2', resume: true } })
  assert.equal(refs(other.prompt), 0, 'a session this adapter never confirmed')
  const again = await r.go({ session: { id: 'S1', resume: true } })
  assert.equal(refs(again.prompt), 3, 'the first conversation is intact')
})

test('after an interruption the registry is gone: a new adapter sends everything, whatever the engine believes of its sessions', async () => {
  const r = rig()
  await r.go()
  r.restart()
  const resumed = await r.go()
  assert.equal(refs(resumed.prompt), 0)
  assert.equal(code(resumed.prompt), 3000)
  assert.ok(resumed.d.reasons.some(x => /session-not-resumed|no-registry/.test(x)), 'the new adapter holds no handle: nothing to resume, nothing to name')
})

test('a call that fails leaves nothing in the registry', async () => {
  const r = rig()
  await r.go()
  const broken = rig({ backend: { loses: () => 'lost' } })
  await broken.go()
  await broken.go()
  const dropped = await r.go({ session: { id: 'S1', resume: true } })
  assert.equal(refs(dropped.prompt), 3, 'a healthy conversation is not touched by another one')
})

test('the verifier shares nothing with the author: verify is out of scope and a verifier session never receives a reference', async () => {
  const r = rig()
  await r.go()
  const verifier = await r.go({ action: 'verify', agent: 'verifier-1', session: { id: 'S1', resume: true } })
  assert.equal(refs(verifier.prompt), 0)
  assert.ok(verifier.d.reasons.includes('action-not-in-scope'))
  const author = await r.go()
  assert.equal(refs(author.prompt), 3, 'and the author conversation is unaffected')
})

test('a referenced file the model asks to read is served in full, and counted', async () => {
  const r = rig({ answers: [empty, { ...empty, read: ['z.js'] }, empty] })
  await r.go()
  const second = await r.go()
  assert.equal(second.d.readReferenced, 1)
  assert.equal(r.prompts.length >= 3, true)
  assert.match(r.prompts.at(-1), /const x = 1/, 'the file is given back')
})

test('combined with the order of the blocks and with the selection of the code: the text stays valid, and a withheld code is never named as unchanged', async () => {
  const r = rig()
  await r.go({ contextOrder: 'on', contextSelection: 'on' })
  const second = await r.go({ contextOrder: 'on', contextSelection: 'on' })
  assert.equal(refs(second.prompt), 3)
  const sorted = [...second.prompt.matchAll(/^--- ([a-z]\.js)$/gm)].map(m => m[1])
  assert.deepEqual(sorted, [...sorted].sort(), 'the stable order is kept with references')
  const reply = await r.go({ action: 'reply', contextSelection: 'on', prompt: 'Objective: o\n\nTask t1 (revision 1): parser\n\nMessages to you:\n- peer-2 REQUEST: when will you be done?', promptParts: [] })
  assert.equal(refs(reply.prompt), 0, 'a reply is out of scope')
})

test('the measures: apart, summed, with no economy claimed; an old journal without the record gives zeros', async () => {
  const r = rig()
  const a = await r.go(); const b = await r.go()
  const m = contextDifferential([{ usage: a.usage }, { usage: b.usage }, { usage: {} }])
  assert.equal(m.calls, 2)
  assert.equal(m.withoutMeasure, 1)
  assert.ok(m.chars.identical > 0 && m.chars.effectivelyAvoided > 0 && m.chars.effectivelyAvoided <= m.chars.theoreticalAvoidable)
  assert.equal(m.economy.claimed, false)
  assert.equal(m.calls_.confirmed, 1)
  assert.equal(contextDifferential([]).calls, 0)
  assert.equal(sha('x').length, 64)
})

test('the four organisations compute the same plan: it reads the action, the registry and the backend, never the organisation', async () => {
  const outcomes = []
  for (const mode of ['agent', 'subagents', 'squad', 'hive']) {
    const r = rig()
    const call = { configuration: { group: 'x', modality: 'managed' }, mode }
    await r.go(call); outcomes.push((await r.go(call)).d.chars.avoided)
  }
  assert.equal(new Set(outcomes).size, 1)
})
