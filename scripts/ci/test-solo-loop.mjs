// SOLO as an autonomous agent: one agent, as many activations as the evidence and the budget allow. It produces, the engine runs the check without a
// model, and what the engine measured decides: repair, accept (an internal validation, not the person's acceptance) or stop, with a kind, a reason and a
// certainty; an origin that is not established is said unknown. Never a sub-agent. The tests use a scripted model and a shell project (nothing of HydroSim).
// Run: node --test scripts/ci/test-solo-loop.mjs
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { open } from '../../app/mission.mjs'
import { runMission } from './core/mission.mjs'
import { authorise } from './core/home.mjs'
import { confined } from '../../adapters/sandbox.mjs'
import { decide, brief, proofOfCheck, weakestProof, proofFromJournal, PROOFS } from '../../core/loop.mjs'
import { setup } from './core/setup.mjs'

const skip = !confined() && 'no sandbox'
const project = () => { const dir = mkdtempSync(join(tmpdir(), 'myrmind-loop-')); writeFileSync(join(dir, 'sum.sh'), 'echo 0\n'); authorise(dir); return dir }
const CASES = [[2, 3, 5], [0, 0, 0], [-1, 1, 0], [10, 5, 15]]
/** a sum.sh that is right on the cases of the mask and wrong on the others */
const sumSh = (mask, attempt = 0) => `# attempt ${attempt}\ncase "$1 $2" in\n${CASES.map(([a, b, w], i) => `"${a} ${b}") echo ${mask[i] ? w : 99};;`).join('\n')}\nesac\n`
/** a check that prints TAP counts and names the failure with a note (the note decides whether two failures look the same) */
const checkJs = note => `const { execSync } = require('node:child_process'); let pass = 0, fail = 0
for (const [a, b, w] of ${JSON.stringify(CASES)}) { let got; try { got = Number(execSync('sh sum.sh ' + a + ' ' + b).toString().trim()) } catch { got = NaN }; if (got === w) pass++; else { fail++; console.log('not ok - ${note} ' + a + ' ' + b) } }
console.log('# pass ' + pass); console.log('# fail ' + fail); process.exit(fail ? 1 : 0)\n`
const envCheck = `console.error('Error: getaddrinfo EAI_AGAIN registry.example.org'); process.exit(1)\n`
const vagueCheck = note => `console.log('${note} went wrong'); process.exit(1)\n`
const FULL = [true, true, true, true]

/** @param {(n: number, prompt: string) => any} step the n-th work answer (1-based) */
const model = (step, seen = []) => o => {
  const p = o.prompt
  if (/To change files, give in "files"/.test(p)) { seen.push(p); return { read: [], files: [], summary: 'done', lesson: '', blocked: '', tasks: [], ...step(seen.length, p) } }
  if (o.schema?.properties?.verdict) return { read: [], verdict: 'pass', reasons: 'looks right' }
  return { read: [], text: 'No remark.' }
}
const deliver = (mask, check = checkJs('case'), command = 'node check.js', attempt = 0) => ({ files: [{ path: 'sum.sh', content: sumSh(mask, attempt) }, { path: 'check.js', content: check }], check: command })
const go = (step, extra = {}) => {
  const dir = extra.dir ?? project(), prompts = []
  return runMission({ workspace: dir, mission: extra.mission, mode: 'agent', objective: 'make sum.sh add', approval: 'never', routing: { policy: 'fixed', fixed: 'm1.low' }, modality: 'managed', budget: extra.budget, test: extra.test, signal: extra.signal,
    accesses: [{ id: 'm1', backend: 'fake', model: 'm', effort: 'low', modalities: ['managed'], answer: model(step, prompts) }] }).then(done => ({ done, dir, prompts, events: open(dir).events() }))
}
const decided = events => events.filter(e => e.type === 'loop.decided').map(e => e.payload)
const calls = events => events.filter(e => e.type === 'activation.started' && e.payload.kind === 'cognitive').length
const noSubAgent = events => assert.equal(events.filter(e => e.type === 'agent.created').length, 1, 'one agent, ever')

test('a mission that succeeds at the first activation: one call, the engine ran the check, accepted as an internal validation', { skip }, async () => {
  const { done, events } = await go(() => deliver(FULL))
  assert.equal(calls(events), 1); noSubAgent(events)
  assert.deepEqual(decided(events).map(d => [d.action, d.kind, d.repairs]), [['accept', 'satisfied', 0]])
  const d = done.tasks[0].delivery
  assert.equal(d.internalValidation, 'passed'); assert.equal(d.accepted, false, 'the person accepts, not the loop'); assert.equal(d.awaitingPerson, true)
})

test('a mission that needs several corrections: each repair is told what the checks found, and what was learnt is capitalised', { skip }, async () => {
  const { done, events, prompts } = await go(n => deliver(n === 1 ? [true, false, false, false] : n === 2 ? [true, true, false, false] : FULL, undefined, undefined, n))
  assert.equal(calls(events), 3); noSubAgent(events)
  assert.deepEqual(decided(events).map(d => d.action), ['repair', 'repair', 'accept'])
  assert.match(prompts[1], /Repair 1 of at most 4/); assert.match(prompts[2], /Repair 2 of at most 4/); assert.match(prompts[1], /not ok - case/, 'the real output of the check reaches the agent')
  assert.ok(!/Repair 1 of/.test(prompts[2]) || /revision 1: FAILED/.test(prompts[2]), 'the history is summarised, not replayed')
  assert.equal(done.tasks[0].delivery.internalValidation, 'passed')
  const fix = events.find(e => e.type === 'claim.asserted' && /^fix-/.test(e.payload.claim))
  assert.ok(fix && fix.payload.kind === 'method', 'the repair is knowledge'); assert.ok(events.some(e => e.type === 'evidence.attached' && e.payload.claim === fix.payload.claim && e.payload.author === 'engine' && e.payload.strength === 3))
  assert.ok(events.filter(e => e.type === 'check.recorded').every(e => e.payload.signature !== undefined && 'measure' in e.payload), 'the journal keeps what the checks measured')
})

test('a regression introduced by a repair is seen and told, and repeated regressions stop the loop', { skip }, async () => {
  const worse = await go(n => deliver(n === 1 ? [true, true, false, false] : n === 2 ? [true, false, false, false] : FULL, undefined, undefined, n))
  assert.equal(decided(worse.events)[1].regressed, true, 'the second check is worse than the first')
  assert.match(worse.prompts[2], /made the results WORSE/); assert.equal(worse.done.tasks[0].delivery.internalValidation, 'passed')
  const stuck = await go(n => deliver(n === 1 ? [true, true, true, false] : n === 2 ? [true, true, false, false] : n === 3 ? [true, false, false, false] : [false, false, false, false], undefined, undefined, n))
  const last = decided(stuck.events).at(-1)
  assert.equal(last.action, 'stop'); assert.equal(last.kind, 'no-progress'); assert.match(last.reason, /worse/); assert.equal(calls(stuck.events), 3, 'no fourth attempt once two repairs in a row made it worse')
})

test('the same files handed in again after a refusal stop the task at once (no progress), and are never accepted', { skip }, async () => {
  const { done, events } = await go(() => deliver([true, true, true, false]))
  assert.ok(events.some(e => e.type === 'task.stalled')); assert.equal(calls(events), 2); assert.equal(done.status, 'WAITING_USER'); assert.ok(done.tasks.every(t => !t.delivery.accepted)); noSubAgent(events)
})

test('a persistent identical error stops the loop, said with its kind', { skip }, async () => {
  const { done, events, prompts } = await go(n => deliver([true, true, true, false], undefined, undefined, n))
  assert.deepEqual(decided(events).map(d => d.action + ':' + d.kind), ['repair:product', 'repair:product', 'stop:repeated-error'])
  assert.equal(calls(events), 3); assert.match(prompts[2], /do not repeat that approach/, 'the second identical failure asks for another approach')
  assert.equal(done.status, 'WAITING_USER'); assert.equal(done.tasks[0].delivery.internalValidation, 'failed'); noSubAgent(events)
})

test('an absence of measurable progress stops the loop even when the failures differ', { skip }, async () => {
  const notes = ['alpha', 'beta', 'gamma', 'delta']
  const { events } = await go(n => deliver([true, true, false, false], checkJs(notes[n - 1]), undefined, n))
  const last = decided(events).at(-1)
  assert.equal(last.action, 'stop'); assert.equal(last.kind, 'no-progress'); assert.match(last.reason, /did not improve/); assert.equal(calls(events), 3)
})

test('an environmental failure stops at once: repairing the product would change nothing', { skip }, async () => {
  const { events, done } = await go(() => deliver(FULL, envCheck))
  assert.equal(calls(events), 1); assert.deepEqual(decided(events).map(d => d.action + ':' + d.kind + ':' + d.certainty), ['stop:environment:established'])
  assert.notEqual(done.status, 'SUCCESS')
})

test('a diagnosis that is uncertain is said unknown, repaired a bounded number of times, and never presented as established', { skip }, async () => {
  const words = ['alpha', 'beta', 'gamma', 'delta']
  const { events, prompts } = await go(n => deliver(FULL, vagueCheck(words[n - 1]), undefined, n))
  const checks = events.filter(e => e.type === 'check.recorded').map(e => e.payload)
  assert.ok(checks.every(c => c.origin === 'unknown' && c.certainty === 'uncertain'), 'nothing shows who is at fault')
  const last = decided(events).at(-1)
  assert.equal(last.action, 'stop'); assert.equal(last.kind, 'unknown'); assert.equal(last.certainty, 'uncertain'); assert.equal(calls(events), 3)
  assert.match(prompts[1], /NOT established/)
})

test('an exhausted budget stops the loop with its kind instead of calling again', { skip }, async () => {
  const { events } = await go(n => deliver([true, true, true, false], undefined, undefined, n), { budget: { maxModelCalls: 2 } })
  const last = decided(events).at(-1)
  assert.equal(last.action, 'stop'); assert.equal(last.kind, 'budget'); assert.equal(calls(events), 2)
  const d = decide({ checks: [{ revision: 1, pass: false, command: 'x', trivial: false, origin: 'product', certainty: 'established', signature: 'a', measure: null, code: 1, seq: 1 }], budget: { limit: 1000, spent: 900, reserved: 0, calls: 1 } })
  assert.equal(d.kind, 'budget', 'less left than one more attempt costs')
})

test('a mandatory check that can not be run leaves the work unverified and is not repaired', { skip }, async () => {
  const { events, done } = await go(() => deliver(FULL), { test: 'true' })
  assert.equal(calls(events), 1, 'no repair loop on a check that proves nothing'); assert.ok(events.some(e => e.type === 'task.unverifiable'))
  assert.notEqual(done.status, 'SUCCESS'); assert.equal(decided(events).length, 0)
})

test('a mission whose process dies between two attempts resumes where it was, deciding nothing twice', { skip }, async () => {
  const { spawn } = await import('node:child_process')
  const dir = project(), mission = 'resume-loop'
  const child = spawn(process.execPath, [new URL('./core/solo-child.mjs', import.meta.url).pathname, dir, mission], { stdio: 'ignore' })
  const deadline = Date.now() + 60000
  // wait until the first repair has been decided and the second attempt is in flight (the child hangs inside it), then kill the process
  for (;;) {
    let seen = []; try { seen = open(dir).events() } catch {}
    if (seen.some(e => e.type === 'loop.decided') && seen.filter(e => e.type === 'activation.started' && e.payload.kind === 'cognitive').length >= 2) break
    assert.ok(Date.now() < deadline, 'the child reached its second attempt'); await new Promise(r => setTimeout(r, 100))
  }
  child.kill('SIGKILL'); await new Promise(r => child.on('exit', r))
  const before = decided(open(dir).events()).length
  const second = await go(() => deliver(FULL, undefined, undefined, 9), { dir, mission })
  const all = decided(second.events), keys = all.map(d => `${d.task}:${d.revision}`)
  assert.equal(before, 1); assert.equal(new Set(keys).size, keys.length, 'each revision is decided once, before and after the interruption')
  assert.equal(all.at(-1).action, 'accept'); assert.equal(second.done.tasks[0].delivery.internalValidation, 'passed'); noSubAgent(second.events)
  assert.match(second.prompts[0], /Repair \d of at most 4/, 'the resumed attempt is told what the checks found before the interruption')
})

test('the same loop on another kind of project: nothing in it is about one scenario', { skip }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'myrmind-loop-')); writeFileSync(join(dir, 'greet.js'), 'module.exports = () => "bye"\n'); authorise(dir)
  const good = 'module.exports = name => "hello " + name\n'
  const t = 'const g = require("./greet"); const ok = g("ann") === "hello ann"; console.log(ok ? "# pass 1\\n# fail 0" : "not ok - greets\\n# pass 0\\n# fail 1"); process.exit(ok ? 0 : 1)\n'
  const { events, done } = await go(n => ({ files: [{ path: 'greet.js', content: n === 1 ? 'module.exports = () => "hi"\n' : good }, { path: 'greeting.test.js', content: t }], check: 'node greeting.test.js' }), { dir })
  assert.deepEqual(decided(events).map(d => d.action), ['repair', 'accept']); assert.equal(done.tasks[0].delivery.internalValidation, 'passed')
})

test('the brief is compact: it summarises the last attempts, not the whole history', () => {
  const checks = Array.from({ length: 12 }, (_, i) => ({ revision: i + 1, pass: false, command: 'x', trivial: false, origin: 'product', certainty: 'established', signature: 's' + i, measure: { pass: i, fail: 3 }, code: 1, seq: i }))
  const lines = brief(checks, { action: 'repair', kind: 'product', reason: '', certainty: 'established', repairs: 11, regressed: false, changeApproach: false, origin: 'product', signature: 's11' }).split('\n')
  assert.ok(lines.length <= 9)
})

// ---- issue #4: the proof behind an acceptance ----
const passed = (extra = {}) => ({ revision: 1, pass: true, command: 'node check.js', trivial: false, origin: null, certainty: null, signature: null, measure: null, code: 0, seq: 1, ...extra })

test('an acceptance says whose check stood behind it, and the decisions are the same as before', () => {
  assert.deepEqual(PROOFS, ['internal-check', 'independent-check', 'user'])
  const author = decide({ checks: [passed({ source: 'author' })] })
  const unrecorded = decide({ checks: [passed()] })
  const person = decide({ checks: [passed({ source: 'person' })] })
  for (const d of [author, unrecorded, person]) assert.deepEqual([d.action, d.kind, d.certainty], ['accept', 'satisfied', 'established'], 'satisfied is not renamed, and not changed')
  assert.equal(author.proof, 'internal-check')
  assert.equal(unrecorded.proof, 'internal-check', 'a journal that does not say who proposed the command is read as the author\'s own: the weakest')
  assert.equal(person.proof, 'independent-check')
  // Several checks on the revision: the acceptance is as strong as the weakest that passed.
  assert.equal(decide({ checks: [passed({ source: 'person', seq: 1 }), passed({ source: 'author', seq: 2 })] }).proof, 'internal-check')
  assert.equal(weakestProof([{ pass: true, source: 'person' }]), 'independent-check')
  assert.equal(weakestProof([]), null)
  assert.equal(proofOfCheck({ source: 'person' }), 'independent-check')
  // Only an acceptance has a proof.
  const failed = decide({ checks: [passed({ pass: false, code: 1, origin: 'product', certainty: 'established', signature: 'a', measure: { pass: 1, fail: 1 }, source: 'author' })] })
  assert.deepEqual([failed.action, failed.proof], ['repair', null])
  assert.equal(decide({ checks: [] }).proof, null)
})

test('loop.decide computes the proof from the journal and never trusts the one declared', () => {
  const decision = { action: 'accept', kind: 'satisfied', reason: 'passed', certainty: 'established', repairs: 0, regressed: false, changeApproach: false, origin: null, signature: null }
  /** One task with checks recorded as given, then an acceptance that declares `proof`; returns what the journal kept. */
  const run = (checks, declared, { action = 'accept', revision = 1 } = {}) => {
    const s = setup({ mode: 'agent', agents: ['solo'], tasks: [{ requirements: { verifiability: 'none' } }] })
    s.deliver('t1', 'solo', 'x1')
    for (const [i, c] of checks.entries()) s.ok('check.record', 'engine', { task: 't1', revision: 1, activation: `chk-${i}`, command: `c${i}`, pass: true, trivial: false, code: 0, signals: [], signature: null, measure: null, files: [], ...c })
    s.ok('loop.decide', 'engine', { task: 't1', revision, decision: { ...decision, action, kind: action === 'accept' ? 'satisfied' : 'human', proof: declared } })
    return s.engine.events().findLast(e => e.type === 'loop.decided').payload.proof
  }
  assert.equal(run([{ source: 'person' }], 'internal-check'), 'independent-check', 'the journal decides, not the declaration')
  assert.equal(run([{ source: 'author' }], 'independent-check'), 'internal-check')
  assert.equal(run([{ source: 'person' }, { source: 'somebody' }], 'independent-check'), 'internal-check', 'a check of unknown source is the weakest: the acceptance is as strong as that')
  assert.equal(run([{ source: 'person' }, {}], 'independent-check'), 'internal-check')
  assert.equal(run([{ source: 'person' }, { source: 'author' }], 'independent-check'), 'internal-check')
  assert.equal(run([{ source: 'person' }], 'user'), 'independent-check', 'the loop never produces the proof of a person\'s own decision')
  assert.equal(run([{ source: 'author' }], 'user'), 'internal-check')
  // What is not admissible does not make a level: trivial, failed, none.
  assert.equal(run([{ source: 'person', trivial: true }], 'independent-check'), null, 'a trivial check proves nothing: the level stays unknown')
  assert.equal(run([{ source: 'person', pass: false, code: 1, origin: 'product', certainty: 'established' }], 'independent-check'), null, 'a failed check is no proof')
  assert.equal(run([{ source: 'person', trivial: true }, { source: 'author' }], null), 'internal-check', 'the weakest of the ADMISSIBLE ones')
  assert.equal(run([], 'independent-check'), null, 'no check: unknown, whatever is declared')
  assert.equal(run([{ source: 'person' }], 'independent-check', { action: 'stop' }), null, 'only an acceptance carries one')
  // A check of an older revision does not count for a later one.
  const s = setup({ mode: 'agent', agents: ['solo'], tasks: [{ requirements: { verifiability: 'none' } }] })
  s.deliver('t1', 'solo', 'x1')
  s.ok('check.record', 'engine', { task: 't1', revision: 1, activation: 'chk-1', command: 'c', pass: false, trivial: false, code: 1, signals: [], signature: 'a', measure: null, files: [], origin: 'product', certainty: 'established', source: 'person' })
  s.ok('loop.decide', 'engine', { task: 't1', revision: 1, decision: { ...decision, action: 'repair', kind: 'product', proof: 'independent-check' } })
  assert.equal(s.engine.events().find(e => e.type === 'loop.decided').payload.proof, null)
  assert.deepEqual(proofFromJournal([{ revision: 1, pass: true, trivial: false, source: 'person' }], 2), null, 'a check of revision 1 says nothing of revision 2')
  // check.record keeps a known source only.
  const t = setup({ mode: 'agent', agents: ['solo'], tasks: [{ requirements: { verifiability: 'none' } }] })
  t.deliver('t1', 'solo', 'x1')
  for (const [i, source] of ['person', 'author', 'somebody', undefined].entries()) t.ok('check.record', 'engine', { task: 't1', revision: 1, activation: `chk-${i}`, command: 'c', pass: true, trivial: false, code: 0, signals: [], signature: null, measure: null, files: [], ...source === undefined ? {} : { source } })
  assert.deepEqual(t.engine.events().filter(e => e.type === 'check.recorded').map(e => e.payload.source), ['person', 'author', null, null])
})

test('SOLO: the check the author proposed is an internal check, in the journal and in the delivery shown, and the mission is not called satisfied by a person', { skip }, async () => {
  const { done, events } = await go(() => deliver(FULL))
  const [first] = decided(events)
  assert.deepEqual([first.action, first.kind, first.certainty, first.proof], ['accept', 'satisfied', 'established', 'internal-check'])
  assert.equal(events.find(e => e.type === 'check.recorded').payload.source, 'author')
  assert.equal(done.tasks[0].delivery.proof, 'internal-check')
  assert.equal(done.tasks[0].delivery.accepted, false)
})

test('a journal written before the field replays to the same acceptance: internal check', () => {
  // The checks as a 0.4.0 journal holds them: no source.
  const old = [{ revision: 1, pass: true, command: 'node check.js', trivial: false, origin: null, certainty: null, signature: null, measure: { pass: 9, fail: 0 }, code: 0, seq: 7 }]
  const d = decide({ checks: old })
  assert.deepEqual([d.action, d.kind, d.certainty, d.proof], ['accept', 'satisfied', 'established', 'internal-check'])
})

test('SOLO with a command given by the person: the delivery shows the proof of the checks run AFTER the delivery, separately from the person\'s acceptance', { skip }, async () => {
  const mine = '[ "$(sh sum.sh 2 3)" = 5 ]'
  const { done, events } = await go(() => deliver(FULL), { test: mine })
  const checks = events.filter(e => e.type === 'check.recorded').map(e => e.payload)
  assert.ok(checks.length >= 1 && checks.every(c => c.source === 'person' && c.command === mine), 'the engine ran the command the person chose, and said so')
  const delivery = done.tasks[0].delivery
  assert.equal(delivery.proof, 'independent-check', 'taken from the journal: the check ran after the delivery, it is not in the result of the task')
  assert.equal(delivery.internalValidation === 'passed' || delivery.internalValidation === 'none', true)
  // The proof of a check is not the person's acceptance: whichever the state of the task, `accepted` is read from the task, not from the proof.
  assert.equal(delivery.accepted, done.tasks[0].state === 'done')
})
