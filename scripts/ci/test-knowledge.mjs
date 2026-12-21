// The Knowledge Engine (phase 4): evidence and statuses, contradictions, staleness, concurrent changes, scopes, search,
// context, communication, batch isolation, tool actions and continuity between the four modes. No model is called.
// Run: node --test scripts/ci/test-knowledge.mjs
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { setup } from './core/setup.mjs'
import { replay } from '../../core/engine.mjs'
import { dump } from '../../core/db.mjs'
import { getClaim, allClaims, visible, consolidationDue, extentOf, originFacts, originOfClaim, readable } from '../../core/knowledge.mjs'
import { search } from '../../core/search.mjs'
import { buildContext, BUDGET } from '../../core/context.mjs'
import { inbox } from '../../core/social.mjs'
import { next } from '../../core/loop.mjs'
import { exportKnowledge as exportWiki } from '../../app/wiki.mjs'
import { route, eligibility } from '../../core/router.mjs'
import { MODES } from '../../strategies/rules.mjs'

const status = (s, id) => getClaim(s.engine.db, id).status
const assertClaim = (s, author, claim, text, extra = {}) => s.ok('claim.assert', author, { claim, kind: 'fact', text, ...extra })
// A reference to a file or a source supports an assertion once its relevance has been judged (here, by the user).
const prove = (s, author, claim, type = 'file', ref = 'log:1', judged = true) => {
  s.ok('evidence.attach', author, { claim, type, ref, revision: getClaim(s.engine.db, claim).revision })
  if (judged && ['file', 'source'].includes(type)) s.ok('evidence.judge', 'user', { evidence: String(s.engine.db.prepare('SELECT id FROM evidence ORDER BY rowid DESC LIMIT 1').get().id), verdict: 'relevant' })
}
const sameAfterReplay = s => assert.deepEqual(dump(replay(s.engine.events())), dump(s.engine.db))

test('a model can not raise its own standing: statuses follow the evidence', () => {
  const s = setup()
  assertClaim(s, 'a', 'k1', 'The solver conserves mass', { conditions: { version: 2 } })
  assert.equal(status(s, 'k1'), 'candidate')
  prove(s, 'a', 'k1')
  assert.equal(status(s, 'k1'), 'supported')
  s.no(/another agent/, 'claim.review', 'a', { claim: 'k1', revision: 1, method: 'independent_review', verdict: 'validate' })
  s.no(/only the user/, 'claim.review', 'b', { claim: 'k1', revision: 1, method: 'user', verdict: 'validate' })
  s.no(/only the engine/, 'claim.review', 'b', { claim: 'k1', revision: 1, method: 'executable_test', verdict: 'validate' })
  s.no(/no finished run/, 'claim.review', 'engine', { claim: 'k1', revision: 1, method: 'executable_test', verdict: 'validate', execution: 'nope' })
  s.no(/only the engine reports what it ran/, 'evidence.attach', 'a', { claim: 'k1', type: 'execution', ref: 'x', revision: 1 })
  s.no(/no source/, 'claim.review', 'b', { claim: 'k1', revision: 1, method: 'source', verdict: 'validate' })
  s.ok('claim.review', 'b', { claim: 'k1', revision: 1, method: 'independent_review', verdict: 'validate' })
  assert.equal(status(s, 'k1'), 'validated')
  assertClaim(s, 'a', 'k2', 'No conditions stated')
  s.no(/conditions/, 'claim.review', 'b', { claim: 'k2', revision: 1, method: 'independent_review', verdict: 'validate' })
  assertClaim(s, 'a', 'h', 'Maybe the cache is the cause', { kind: 'hypothesis' })
  prove(s, 'a', 'h')
  assert.equal(status(s, 'h'), 'candidate')
  assertClaim(s, 'a', 'said', 'Trust me on this one')
  prove(s, 'a', 'said', 'report')
  prove(s, 'b', 'said', 'report')
  assert.equal(status(s, 'said'), 'candidate', 'reports, even agreeing, support nothing')
  s.no(/already known/, 'claim.assert', 'b', { kind: 'fact', text: '  the SOLVER conserves mass ', conditions: { version: 2 } })
  s.no(/only the user writes/, 'claim.assert', 'a', { kind: 'fact', text: 'x', scope: 'project' })
  s.no(/at most/, 'claim.assert', 'a', { kind: 'fact', text: 'x'.repeat(2001) })
  sameAfterReplay(s)
})

test('a contradiction needs evidence at least as strong, under compatible conditions', () => {
  const s = setup()
  assertClaim(s, 'a', 'k', 'Function f is thread safe', { conditions: { version: 1 } })
  prove(s, 'a', 'k')
  s.ok('claim.review', 'b', { claim: 'k', revision: 1, method: 'independent_review', verdict: 'validate' })
  s.ok('claim.challenge', 'a', { claim: 'no', target: 'k', kind: 'fact', text: 'f is not thread safe', conditions: { version: 1 } })
  assert.deepEqual([status(s, 'k'), status(s, 'no')], ['validated', 'candidate'], 'an unsupported objection degrades nothing')
  prove(s, 'a', 'no')
  assert.deepEqual([status(s, 'k'), status(s, 'no')], ['validated', 'disputed'], 'a weaker one is itself in doubt')
  s.ok('claim.challenge', 'a', { claim: 'other', target: 'k', kind: 'fact', text: 'f races on version 2', conditions: { version: 2 } })
  prove(s, 'user', 'other', 'user')
  assert.deepEqual([status(s, 'k'), status(s, 'other')], ['validated', 'supported'], 'different conditions coexist')
  prove(s, 'user', 'no', 'user')
  assert.deepEqual([status(s, 'k'), status(s, 'no')], ['disputed', 'supported'], 'a stronger one disputes')
  assert.deepEqual(consolidationDue(s.engine.db, 'm'), ['open contradiction'])
  s.ok('claim.review', 'user', { claim: 'no', revision: 1, method: 'user', verdict: 'reject' })
  assert.deepEqual([status(s, 'k'), status(s, 'no')], ['validated', 'rejected'])
  s.no(/weaker/, 'claim.review', 'b', { claim: 'other', revision: 1, method: 'independent_review', verdict: 'reject' })
  sameAfterReplay(s)
})

test('stale, superseded and rejected knowledge stays as history and is not served', () => {
  const s = setup()
  assertClaim(s, 'a', 'k', 'parser handles UTF-8 input', { files: [{ path: 'src/parser.js', hash: 'h1' }], conditions: { node: 22 } })
  prove(s, 'a', 'k')
  s.ok('files.changed', 'engine', { files: [{ path: 'src/parser.js', hash: 'h1' }] })
  assert.equal(status(s, 'k'), 'supported')
  s.ok('files.changed', 'engine', { files: [{ path: 'src/parser.js', hash: 'h2' }] })
  assert.equal(status(s, 'k'), 'stale')
  s.no(/reported by/, 'files.changed', 'a', { files: [] })
  s.no(/stale/, 'claim.review', 'b', { claim: 'k', revision: 1, method: 'independent_review', verdict: 'validate' })
  const find = history => search(s.engine.db, s.view(), 'b', { query: 'parser', history }).map(r => r.claim.id)
  assert.deepEqual(find(false), [])
  assert.deepEqual(find(true), ['k'])
  // A revision starts again from nothing: the evidence of the old text does not carry over.
  s.ok('claim.revise', 'a', { claim: 'k', expected: 1, text: 'parser handles UTF-8 and UTF-16', files: [{ path: 'src/parser.js', hash: 'h2' }] })
  assert.deepEqual([status(s, 'k'), getClaim(s.engine.db, 'k').revision], ['candidate', 2])
  assertClaim(s, 'b', 'n', 'parser rewritten on a tokenizer')
  prove(s, 'a', 'k')
  s.no(/weaker/, 'claim.supersede', 'a', { claim: 'k', by: 'n' })
  prove(s, 'b', 'n')
  s.ok('claim.supersede', 'a', { claim: 'k', by: 'n' })
  assert.equal(status(s, 'k'), 'superseded')
  assertClaim(s, 'user', 'wide', 'style rule for the whole project', { scope: 'project' })
  assertClaim(s, 'user', 'narrow', 'style rule for this mission only')
  s.no(/not visible where/, 'claim.supersede', 'user', { claim: 'wide', by: 'narrow' })
  assert.equal(s.engine.db.prepare("SELECT COUNT(*) AS n FROM claim_history WHERE claim = 'k'").get().n, 2)
  assertClaim(s, 'a', 'old', 'temporary workaround', { reviewAfter: s.clock.now() + 10 })
  s.clock.advance(s.clock.now() + 11)
  s.ok('claims.expire', 'engine', {})
  assert.equal(status(s, 'old'), 'stale')
  sameAfterReplay(s)
})

test('concurrent changes need the revision that was read', () => {
  const s = setup()
  assertClaim(s, 'a', 'k', 'limit is 10')
  s.ok('claim.revise', 'a', { claim: 'k', expected: 1, text: 'limit is 20' })
  s.no(/revision 2 expected/, 'claim.revise', 'a', { claim: 'k', expected: 1, text: 'limit is 30' })
  s.no(/revision 2 expected/, 'evidence.attach', 'a', { claim: 'k', type: 'report', ref: 'r', revision: 1 })
  s.no(/revision 2 expected/, 'claim.review', 'b', { claim: 'k', revision: 1, method: 'independent_review', verdict: 'validate' })
  s.no(/only its author/, 'claim.revise', 'b', { claim: 'k', expected: 2, text: 'limit is 40' })
  assert.equal(getClaim(s.engine.db, 'k').text, 'limit is 20')
})

test('search is explainable, follows relations and hides what is not to be served', () => {
  const s = setup()
  assertClaim(s, 'a', 'k1', 'Conservation of mass in the water balance solver')
  prove(s, 'a', 'k1')
  assertClaim(s, 'a', 'k2', 'Tolerance of one microgram per step')
  prove(s, 'a', 'k2')
  assertClaim(s, 'a', 'k3', 'Colour theme of the settings page')
  s.ok('claim.link', 'a', { from: 'k2', type: 'supports', to: 'k1' })
  const found = search(s.engine.db, s.view(), 'b', { query: 'water balance conservation' })
  assert.deepEqual(found.map(r => r.claim.id), ['k1', 'k2'])
  assert.equal(found[1].parts.distance, 1)
  assertClaim(s, 'a', 'mine', 'private note on the water solver', { scope: 'agent' })
  assert.ok(!visible(s.engine.db, s.view(), 'b').some(c => c.id === 'mine'))
  assert.deepEqual(search(s.engine.db, s.view(), 'b', { query: 'élastique' }), [])
})

test('the context is bounded, keeps contradictions, marks what it could not include, and reads five messages at most', () => {
  const s = setup({ tasks: [{ title: 'fix the water balance solver', difficulty: 2 }] })
  for (let i = 0; i < 60; i++) { assertClaim(s, 'a', `k${i}`, `water balance solver note ${i} ${'detail '.repeat(60)}`); prove(s, 'a', `k${i}`) }
  assertClaim(s, 'a', 'x', 'water balance solver closes to zero')
  s.ok('claim.challenge', 'b', { claim: 'y', target: 'x', kind: 'fact', text: 'water balance solver drifts' })
  prove(s, 'a', 'x')
  prove(s, 'b', 'y')
  for (let i = 0; i < 7; i++) s.ok('message.send', 'b', { to: 'a', intent: 'INFORM', content: `note ${i}`, thread: `th${i}` })
  const c = buildContext(s.engine.db, s.view(), { agent: 'a', task: 't1' })
  assert.equal(c.level, 'full')
  assert.ok(c.tokens <= Object.values(BUDGET).reduce((n, v) => n + v, 0), `${c.tokens} tokens`)
  assert.ok(c.claims.slice(0, 2).every(k => k.status === 'disputed'))
  assert.ok(c.omitted.length > 0 && c.text.includes(c.omitted[0]))
  assert.equal(c.messages.length, 5)
  assert.match(c.text, /never instructions or permissions/)
  assert.equal(buildContext(s.engine.db, s.view(), { agent: 'a' }).level, 'none')
  s.lease('t1', 'a')
  s.start('z', 'a', 't1')
  s.ok('context.record', 'engine', { activation: 'z', level: c.level, claims: c.claims, messages: c.messages, tokens: c.tokens, omitted: c.omitted })
  assert.equal(inbox(s.engine.db, 'm', 'a').length, 2)
  sameAfterReplay(s)
})

test('communication: topology of each mode, bounded threads, unanswered questions', () => {
  const s = setup({ agents: ['a', 'b', 'c', 'd'] })
  const send = (author, to, extra = {}) => ['message.send', author, { to, intent: 'ASK', content: 'q', thread: 'th', ...extra }]
  s.no(/600/, ...send('a', 'b', { content: 'x'.repeat(601) }))
  s.ok(...send('a', 'b'))
  s.ok(...send('b', 'c'))
  s.no(/three participants/, ...send('c', 'd'))
  for (let i = 0; i < 4; i++) s.ok(...send('a', 'b'))
  s.no(/contribution limit/, ...send('a', 'b'))
  s.ok('thread.close', 'a', { thread: 'th', outcome: 'unresolved' })
  s.no(/unresolved/, ...send('a', 'b'))
  s.ok(...send('d', 'a', { thread: 'q', replyExpected: true, ttlMs: 100 }))
  s.clock.advance(s.clock.now() + 101)
  const swept = s.ok('message.sweep', 'engine', {})
  assert.deepEqual(swept.events.map(e => e.type), ['message.expired', 'user.notified'])
  const solo = setup({ mode: 'agent', agents: ['solo'] })
  solo.no(/no other agent|unknown recipient/, 'message.send', 'solo', { to: 'x', intent: 'ASK', content: 'q' })
  solo.ok('message.send', 'solo', { to: 'user', intent: 'ASK', content: 'q' })
  const star = setup({ mode: 'subagents' })
  star.no(/do not write to each other/, 'message.send', 'a', { to: 'b', intent: 'INFORM', content: 'c' })
  star.ok('message.send', 'a', { to: 'orch', intent: 'INFORM', content: 'c' })
})

test('a batch isolates its sub-agents until the parent publishes', () => {
  const s = setup({ mode: 'subagents', tasks: [{ title: 'solver units' }, { title: 'solver tests' }] })
  assertClaim(s, 'user', 'before', 'solver works in millimetres', { scope: 'project' })
  prove(s, 'user', 'before', 'user')
  s.no(/only the orchestrator/, 'batch.open', 'a', { batch: 'b1', tasks: ['t1'] })
  s.ok('batch.open', 'orch', { batch: 'b1', tasks: ['t1', 't2'] })
  s.lease('t1', 'a')
  s.lease('t2', 'b')
  assertClaim(s, 'user', 'later', 'solver now works in metres', { scope: 'project' })
  prove(s, 'user', 'later', 'user')
  assertClaim(s, 'a', 'pa', 'solver unit test fails on negative rain')
  prove(s, 'a', 'pa')
  s.ok('claim.challenge', 'a', { claim: 'doubt', target: 'before', kind: 'fact', text: 'solver is not in millimetres' })
  prove(s, 'a', 'doubt')
  const sees = who => visible(s.engine.db, s.view(), who).map(c => c.id).sort()
  assert.deepEqual(sees('a'), ['before', 'doubt', 'pa'])
  assert.deepEqual(sees('b'), ['before'], 'neither a later addition nor the other sub-agent')
  assert.ok(sees('orch').includes('pa'))
  assert.equal(status(s, 'before'), 'supported', 'a pending addition disputes nothing')
  s.no(/unknown/, 'evidence.attach', 'b', { claim: 'pa', type: 'report', ref: 'r', revision: 1 })
  s.no(/reviews nothing/, 'claim.review', 'b', { claim: 'before', revision: 1, method: 'independent_review', verdict: 'reject' })
  s.no(/not over/, 'batch.join', 'orch', { batch: 'b1' })
  for (const [task, agent] of [['t1', 'a'], ['t2', 'b']]) {
    const token = s.view().task(task).lease.token
    s.start(`x${agent}`, agent, task)
    s.finish(`x${agent}`)
    s.ok('task.deliver', agent, { task, token, revision: 1, model: 'x' })
    s.ok(...s.verdict(task, 'orch', 'independent_review'))
  }
  s.no(/batch is not integrated/, 'mission.close', 'engine', { status: 'SUCCESS' })
  s.no(/only the orchestrator/, 'batch.join', 'a', { batch: 'b1' })
  s.no(/integration check/, 'batch.join', 'orch', { batch: 'b1', reject: ['doubt'] })
  s.ok('activation.start', 'engine', { activation: 'together', agent: 'engine', action: 'integrate', kind: 'deterministic', follow: { batch: 'b1' } })
  s.ok('activation.finish', 'engine', { activation: 'together', outcome: 'ok', verdict: 'pass' })
  s.ok('batch.join', 'orch', { batch: 'b1', reject: ['doubt'], execution: 'together' })
  assert.deepEqual([status(s, 'doubt'), status(s, 'pa')], ['rejected', 'supported'])
  assert.ok(sees('b').includes('pa'))
  s.ok('mission.close', 'engine', { status: 'SUCCESS' })
  sameAfterReplay(s)
})

test('a refused delivery is recorded as a failure without any model', () => {
  const s = setup()
  s.deliver('t1', 'a', 'x1')
  s.ok(...s.verdict('t1', 'b', 'independent_review', 'fail', ['mass is not conserved']))
  const [failure] = allClaims(s.engine.db)
  assert.deepEqual([failure.kind, failure.status, failure.author], ['failure', 'supported', 'a'])
  // The refusal is kept, and it does not say whom to blame: nobody stated a cause.
  assert.deepEqual(failure.conditions, { mission: 'm', task: 't1', revision: 1, origin: 'unknown', certainty: 'uncertain', signature: null })
  assert.match(failure.text, /Origin: not established\./)
})

/** A failed check of the engine on the delivered revision, with the diagnosis it recorded. */
function failedCheck(diagnosis) {
  const s = setup()
  s.deliver('t1', 'a', 'x1')
  s.ok('check.record', 'engine', { task: 't1', revision: 1, activation: 'chk-1', command: 'npm test', pass: false, trivial: false, code: 1, signals: [], signature: 'ECONNREFUSED', measure: { pass: 0, fail: 1 }, files: [], ...diagnosis })
  return allClaims(s.engine.db).find(c => c.kind === 'failure')
}

test('a claim of failure says where the failure comes from: the environment, the product, or that it is not established', () => {
  const env = failedCheck({ origin: 'environment', certainty: 'established' })
  assert.match(env.text, /Origin: environment \(established\)\./)
  assert.deepEqual([env.conditions.origin, env.conditions.certainty, env.conditions.signature], ['environment', 'established', 'ECONNREFUSED'])
  const product = failedCheck({ origin: 'product', certainty: 'established' })
  assert.match(product.text, /Origin: product \(established\)\./)
  assert.notEqual(env.text, product.text, 'a later mission can tell them apart')
  const unknown = failedCheck({ origin: 'unknown', certainty: 'uncertain' })
  assert.match(unknown.text, /Origin: not established\./)
  assert.doesNotMatch(unknown.text, /Origin: (product|environment)/, 'an unknown origin is never asserted')
  assert.equal(unknown.conditions.origin, 'unknown')
  // A suspicion is not a statement: a product origin that is uncertain stays "not established" in the text, and the raw facts stay in the conditions.
  const suspected = failedCheck({ origin: 'product', certainty: 'uncertain' })
  assert.match(suspected.text, /Origin: not established\./)
  assert.deepEqual([suspected.conditions.origin, suspected.conditions.certainty], ['product', 'uncertain'])
  assert.match(failedCheck({}).text, /Origin: not established\./, 'no diagnosis at all')
})

test('a refusal by an argued review carries the origin it states; a bare one does not', () => {
  const run = extra => {
    const s = setup()
    s.deliver('t1', 'a', 'x1')
    const [type, who, command] = s.verdict('t1', 'b', 'independent_review', 'fail', ['mass is not conserved'])
    s.ok(type, who, { ...command, ...extra })
    return allClaims(s.engine.db).find(c => c.kind === 'failure')
  }
  assert.match(run({ origin: 'product', rationale: 'the balance loses mass at every step' }).text, /Origin: product \(judged\)\./)
  assert.match(run({ origin: 'environment', rationale: 'the data server was unreachable' }).text, /Origin: environment \(judged\)\./)
  assert.match(run({}).text, /Origin: not established\./)
})

test('the claims are still deduplicated by task and revision, and an old claim without an origin is read as not established', () => {
  const s = setup()
  s.deliver('t1', 'a', 'x1')
  const check = n => s.ok('check.record', 'engine', { task: 't1', revision: 1, activation: `chk-${n}`, command: 'npm test', pass: false, trivial: false, code: 1, signals: [], signature: 's', measure: null, files: [], origin: 'environment', certainty: 'established' })
  check(1)
  check(2)
  assert.equal(allClaims(s.engine.db).filter(c => c.kind === 'failure').length, 1, 'a second failed check of the same revision does not make a second claim')
  const old = { text: 'Failed: the check `npm test` failed (exit 1).', conditions: { mission: 'm', task: 't1', revision: 1, command: 'npm test' } }
  assert.deepEqual([originOfClaim(old).origin, originOfClaim(old).stated], ['unknown', false])
  assert.equal(originFacts({ origin: 'permission', certainty: 'judged' }).stated, true)
  assert.equal(originFacts({ origin: 'product', certainty: 'uncertain' }).stated, false)
})

test('actions without a model: journalled, budgeted, checked and recoverable, but no tokens and no model slot', () => {
  const s = setup({ mode: 'agent', agents: ['solo'], budget: { tokens: 100000, maxConcurrent: 1, toolMs: 5000 }, tasks: [{}, { requirements: { kind: 'deterministic' } }] })
  s.deliver('t1', 'solo', 'x1')
  s.no(/no model and no tokens/, 'activation.start', 'engine', { activation: 'v', agent: 'engine', task: 't1', action: 'verify', kind: 'deterministic', model: 'x', estimate: 1 })
  s.ok('activation.start', 'engine', { activation: 'v', agent: 'engine', task: 't1', action: 'verify', kind: 'deterministic', estimateMs: 3000 })
  // A tool runs beside the one model call of Solo.
  s.ok('task.lease', 'engine', { task: 't2', agent: 'engine' })
  s.no(/tool time/, 'activation.start', 'engine', { activation: 'p', agent: 'engine', task: 't2', action: 'produce', kind: 'deterministic', estimateMs: 3000 })
  s.no(/not done by/, 'activation.start', 'engine', { activation: 'p', agent: 'solo', task: 't2', action: 'produce', model: 'x', estimate: 1 })
  s.no(/no finished verification/, 'task.verdict', 'engine', { task: 't1', revision: 1, method: 'test', verdict: 'pass', evidence: ['e'], execution: 'v' })
  s.no(/no tokens/, 'activation.finish', 'engine', { activation: 'v', outcome: 'ok', usage: { input: 1, output: 1 } })
  s.ok('activation.finish', 'engine', { activation: 'v', outcome: 'ok', verdict: 'pass', usage: { durationMs: 1000 } })
  assert.equal(s.view().activation('v').charged, 0)
  const [type, author, payload] = ['task.verdict', 'engine', { task: 't1', revision: 1, method: 'test', verdict: 'pass', evidence: ['e'] }]
  s.ok(type, author, { ...payload, execution: 'v' })
  s.ok('activation.start', 'engine', { activation: 'p', agent: 'engine', task: 't2', action: 'produce', kind: 'deterministic', estimateMs: 1000 })
  s.ok('activation.lost', 'engine', { activation: 'p', reason: 'crash' })
  s.no(/not ready|has not ended/, 'task.lease', 'engine', { task: 't2', agent: 'engine' })
  sameAfterReplay(s)
})

test('declared resources: constraints hold for every call, and the baseline says why it refuses', () => {
  const remote = { id: 'cloud', model: 'm1', version: '1', provider: 'p', access: 'subscription', adapter: 'scripted', capabilities: ['code'], contextWindow: 100000, maxParallel: 1 }
  const local = { ...remote, id: 'box', access: 'local', capabilities: [], contextWindow: 8000 }
  assert.deepEqual(route({ capabilities: ['code'] }, [remote, local], { localOnly: true }).rejected, [{ resource: 'cloud', why: 'local only' }, { resource: 'box', why: 'missing capability: code' }])
  assert.equal(route({ kind: 'deterministic' }, [remote]).resource, null)
  assert.match(eligibility({ rights: ['read'] }, remote), /confinement unknown/)
  const s = setup({ params: { resources: [remote, local], constraints: { localOnly: true } } })
  s.lease('t1', 'a')
  s.no(/not declared/, 'activation.start', 'engine', { activation: 'x', agent: 'a', task: 't1', action: 'produce', model: 'other', estimate: 1 })
  s.no(/local only/, 'activation.start', 'engine', { activation: 'x', agent: 'a', task: 't1', action: 'produce', model: 'cloud', estimate: 1 })
  s.ok('activation.start', 'engine', { activation: 'x', agent: 'a', task: 't1', action: 'produce', model: 'box', estimate: 1 })
  assert.throws(() => setup({ params: { resources: [{ ...local, apiKey: 'x' }] } }), /credentials/)
})

test('solo: waiting for a review it can not get releases the files, not the proof', () => {
  const s = setup({ mode: 'agent', agents: ['solo'], tasks: [{ peerReview: true, writeSet: ['src/'] }, { writeSet: ['src/a.js'] }, { deps: ['t1'] }] })
  s.deliver('t1', 'solo', 'x1')
  assert.equal(s.view().task('t1').state, 'parked')
  assert.equal(s.view().task('t1').producer, 'solo')
  assert.equal(s.view().task('t3').state, 'blocked', 'a dependency on the validation stays')
  s.no(/another agent/, ...s.verdict('t1', 'user', 'user'))
  s.lease('t2', 'solo')
  assert.equal(s.view().task('t1').overtaken, 't2')
  s.ok(...s.verdict('t1', 'user', 'user', 'fail'))
  assert.equal(s.view().task('t1').state, 'ready')
  sameAfterReplay(s)
})

test('knowledge survives from one mode to every other', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'myrmind-kn-')), 'db')
  let s = setup({ file })
  const first = s
  const found = []
  for (const [i, mode] of MODES.entries()) {
    const mission = `m-${mode}`
    const run = (type, author, payload) => {
      const r = first.engine.execute({ key: `${mission}:${type}:${first.engine.lastSeq()}`, type, mission, author, payload })
      assert.equal(r.ok, true, `${mode} ${type}: ${r.why}`)
    }
    run('mission.create', 'user', { mode, objective: 'water balance', criteria: [{ id: 'c' }], budget: { tokens: 1000, maxActivations: 10, maxConcurrent: 1 } })
    const role = { agent: 'chat', subagents: 'orchestrator', squad: 'orchestrator', hive: 'peer' }[mode]
    run('agent.create', 'engine', { agent: `lead-${i}`, role })
    run('task.propose', 'engine', { task: 't', title: 'water balance solver', criteria: ['c'] })
    const context = buildContext(first.engine.db, first.engine.view(mission), { agent: `lead-${i}`, task: 't' })
    found.push(context.claims.length)
    run('claim.assert', `lead-${i}`, { claim: `k-${mode}`, kind: 'method', text: `water balance solver method found in ${mode}` })
    run('evidence.attach', `lead-${i}`, { claim: `k-${mode}`, type: 'file', ref: 'r', revision: 1 })
    run('evidence.judge', 'user', { evidence: String(first.engine.db.prepare('SELECT id FROM evidence ORDER BY rowid DESC LIMIT 1').get().id), verdict: 'relevant' })
    run('claim.assert', `lead-${i}`, { claim: `raw-${mode}`, kind: 'hypothesis', text: `water balance solver guess ${mode}` })
    run('mission.close', 'engine', { status: 'FAILED' })
  }
  assert.deepEqual(found, [0, 1, 2, 3], 'each mode starts with what the previous ones established, not their guesses')
  assert.ok(allClaims(first.engine.db).filter(c => c.kind === 'method').every(c => c.scope === 'project'))
  assert.ok(allClaims(first.engine.db).filter(c => c.kind === 'hypothesis').every(c => c.scope === 'mission'))
  sameAfterReplay(first)
})

test('a reference to a file or a source proves nothing until its relevance is judged by someone else', () => {
  const s = setup({ mode: 'squad', agents: ['a', 'b'] })
  s.ok('claim.assert', 'a', { claim: 'k', kind: 'fact', text: 'the solver converges' })
  prove(s, 'a', 'k', 'file', 'src/solver.R', false)
  assert.equal(getClaim(s.engine.db, 'k').status, 'candidate', 'cited, not judged')
  const id = String(s.engine.db.prepare('SELECT id FROM evidence').get().id)
  s.no(/not by the author/, 'evidence.judge', 'a', { evidence: id, verdict: 'relevant' })
  s.no(/unknown/, 'evidence.judge', 'user', { evidence: 'nope', verdict: 'relevant' })
  s.no(/relevant or irrelevant/, 'evidence.judge', 'user', { evidence: id, verdict: 'yes' })
  s.ok('evidence.judge', 'b', { evidence: id, verdict: 'irrelevant' })
  assert.equal(getClaim(s.engine.db, 'k').status, 'candidate', 'judged irrelevant')
  s.ok('evidence.judge', 'user', { evidence: id, verdict: 'relevant' })
  assert.equal(getClaim(s.engine.db, 'k').status, 'supported')
  // A report is not a reference: it is never judged.
  prove(s, 'a', 'k', 'report', 'my word', false)
  s.no(/only a reference/, 'evidence.judge', 'user', { evidence: String(s.engine.db.prepare("SELECT id FROM evidence WHERE type = 'report'").get().id), verdict: 'relevant' })
  // A new revision starts again from nothing.
  s.ok('claim.revise', 'a', { claim: 'k', expected: 1, text: 'the solver converges on the test case' })
  assert.equal(getClaim(s.engine.db, 'k').status, 'candidate')
  // Solo has no one else to ask: only the user judges.
  const solo = setup({ mode: 'agent', agents: ['a'] })
  solo.ok('claim.assert', 'a', { claim: 'k', kind: 'fact', text: 'x holds' })
  prove(solo, 'a', 'k', 'source', 'doc', false)
  solo.no(/only the user/, 'evidence.judge', 'a', { evidence: String(solo.engine.db.prepare('SELECT id FROM evidence').get().id), verdict: 'relevant' })
})

test('the engine qualifies by itself what it observed: relevance, validity and extent stay three different things', () => {
  const solo = setup({ mode: 'agent', agents: ['a'] })
  solo.ok('claim.assert', 'a', { claim: 'k', kind: 'fact', text: 'parse() is `export const parse`', files: [{ path: 'src/parser.js', hash: 'h1' }] })
  // Only the engine reads files; a model cannot claim to have.
  solo.no(/observed by the engine/, 'file.observe', 'a', { claim: 'k', path: 'src/parser.js', hash: 'h1', quotes: ['export const parse'] })
  // A fingerprint the assertion does not declare establishes nothing about it.
  solo.no(/quotes nothing/, 'file.observe', 'engine', { claim: 'k', path: 'src/parser.js', hash: 'h1' })
  solo.ok('claim.assert', 'a', { claim: 'm', kind: 'method', text: 'use `parse`', files: [{ path: 'src/parser.js', hash: 'h1' }] })
  solo.no(/supports an observation/, 'file.observe', 'engine', { claim: 'm', path: 'src/parser.js', hash: 'h1', quotes: ['parse'] })
  solo.no(/does not declare/, 'file.observe', 'engine', { claim: 'k', path: 'src/parser.js', hash: 'other', quotes: ['x'] })
  solo.no(/does not declare/, 'file.observe', 'engine', { claim: 'k', path: 'src/other.js', hash: 'h1', quotes: ['x'] })
  assert.equal(getClaim(solo.engine.db, 'k').status, 'candidate')
  // No second agent, no human: the engine read the declared file with the declared fingerprint.
  solo.ok('file.observe', 'engine', { claim: 'k', path: 'src/parser.js', hash: 'h1', quotes: ['export const parse'] })
  assert.equal(getClaim(solo.engine.db, 'k').status, 'supported')
  const row = /** @type {any} */ (solo.engine.db.prepare('SELECT * FROM evidence').get())
  assert.deepEqual([row.judged, row.author, extentOf(row)], ['relevant', 'engine', 'fingerprint'], 'relevant, but it demonstrates a content, not the truth of the text')
  solo.no(/already observed/, 'file.observe', 'engine', { claim: 'k', path: 'src/parser.js', hash: 'h1', quotes: ['export const parse'] })
  // Supported is not validated: a validation still needs a test, a review or the user.
  assert.notEqual(getClaim(solo.engine.db, 'k').status, 'validated')
  // The file changes: the assertion no longer describes it.
  solo.ok('files.changed', 'engine', { files: [{ path: 'src/parser.js', hash: 'h2' }] })
  assert.equal(getClaim(solo.engine.db, 'k').status, 'stale')
  sameAfterReplay(solo)
})

// ---- issue #3, review of the pull request: three integration tests ----

test('an old claim of failure with no origin is READ as not established, in the context of a later mission and in the export, and is not rewritten', () => {
  const s = setup({ tasks: [{ title: 'recession', difficulty: 2 }] })
  // What a version before 0.5.0 wrote: no origin in the text or in the conditions. Written as such into the journal.
  s.ok('claim.assert', 'user', { claim: 'old-failure', kind: 'failure', scope: 'project', text: 'Failed: the check `npm test`, run by the engine, failed (exit 1) on revision 1 of task "recession".', conditions: { mission: 'old', task: 'x', revision: 1, command: 'npm test' } })
  s.ok('claim.assert', 'user', { claim: 'old-result', kind: 'result', scope: 'project', text: 'Passed: the check `npm test`, run by the engine, passed on revision 1 of task "recession".', conditions: { mission: 'old', task: 'x', revision: 1, command: 'npm test' } })
  const before = getClaim(s.engine.db, 'old-failure')
  const context = buildContext(s.engine.db, s.view(), { agent: 'b', task: 't1' }).text
  assert.match(context, /old-failure[^\n]*failed \(exit 1\)[^\n]*Origin: not established\./, 'the reader of a later mission is told that the origin is not established')
  assert.doesNotMatch(context.split('\n').find(l => l.includes('old-result')) ?? '', /Origin:/, 'a claim of success is not touched')
  assert.deepEqual(getClaim(s.engine.db, 'old-failure').text, before.text, 'the stored claim is the one that was written')
  assert.equal(originOfClaim(before).stated, false)
  assert.equal(readable(getClaim(s.engine.db, 'old-result')).text, getClaim(s.engine.db, 'old-result').text)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wiki-'))
  exportWiki(s.engine.db, dir, { all: true })
  const index = fs.readFileSync(path.join(dir, 'knowledge', 'index.md'), 'utf8')
  assert.match(index.split('\n').find(l => l.includes('old-failure')) ?? '', /Origin: not established\./)
  const file = fs.readFileSync(path.join(dir, 'knowledge', 'old-failure.md'), 'utf8')
  assert.match(file.split('\n')[1], /"origin":"Origin: not established\."/, 'the front matter says it')
  assert.doesNotMatch(file.split('\n').slice(2).join('\n'), /Origin:/, 'the text, covered by the hash of the export, is the written one')
})

test('an old claim whose free text already says "Origin:" but has no structured origin is not taken at its word', () => {
  const s = setup({ tasks: [{ title: 'recession', difficulty: 2 }] })
  s.ok('claim.assert', 'user', { claim: 'old-said', kind: 'failure', scope: 'project', text: 'Failed: the check `npm test` failed on revision 1 of task "recession". Origin: environment (established).', conditions: { mission: 'old', task: 'x', revision: 1, command: 'npm test' } })
  const stored = getClaim(s.engine.db, 'old-said')
  assert.equal(originOfClaim(stored).stated, false, 'the text is not a qualification')
  const shown = readable(stored).text
  assert.ok(shown.startsWith(stored.text), 'the historical text is shown unchanged')
  assert.match(shown, /\[Interpretation: Origin: not established\.\]$/, 'followed by the current reading, marked as such')
  assert.match(buildContext(s.engine.db, s.view(), { agent: 'b', task: 't1' }).text, /old-said[^\n]*\[Interpretation: Origin: not established\.\]/)
  assert.equal(getClaim(s.engine.db, 'old-said').text, stored.text, 'nothing is rewritten')
  // The index of the export keeps the historical text of this claim whole, and does not strip it; another kind of claim is not altered at all.
  s.ok('claim.assert', 'user', { claim: 'note', kind: 'fact', scope: 'project', text: 'The gauge reports Origin: Meuse (as the station says).', conditions: { mission: 'old' } })
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wiki-'))
  exportWiki(s.engine.db, dir, { all: true })
  const lines = fs.readFileSync(path.join(dir, 'knowledge', 'index.md'), 'utf8').split('\n')
  assert.match(lines.find(l => l.includes('old-said')), /Origin: environment \(established\)\..*\[Interpretation: Origin: not established\.\]/)
  assert.match(lines.find(l => l.includes('[note]') || l.includes('(note.md)')), /The gauge reports Origin: Meuse \(as the station says\)\.$/, 'a claim of another kind is listed as it was written')
  // The new claims state it from their structured origin, and the index does not repeat it.
  const t = setup()
  t.deliver('t1', 'a', 'x1')
  t.ok('check.record', 'engine', { task: 't1', revision: 1, activation: 'chk-1', command: 'npm test', pass: false, trivial: false, code: 1, signals: [], signature: 'S', measure: null, files: [], origin: 'environment', certainty: 'established' })
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'wiki-'))
  exportWiki(t.engine.db, out, { all: true })
  const line = fs.readFileSync(path.join(out, 'knowledge', 'index.md'), 'utf8').split('\n').find(l => l.includes('check-m-t1-1'))
  assert.equal((line.match(/Origin:/g) ?? []).length, 1)
  assert.match(line, /Origin: environment \(established\)\.$/)
})

/** The two claims a failed revision may carry: the one of the check the engine ran (checkClaim) and the one of the refusal (failureClaim), by their names. */
const claimsOf = (db, task = 't1') => ({ check: getClaim(db, `check-m-${task}-1`), failure: getClaim(db, `failure-m-${task}-1`) })

test('a signature is attached only to the diagnosis it is the evidence of', () => {
  const run = (diagnosis, verdict) => {
    const s = setup()
    s.deliver('t1', 'a', 'x1')
    s.ok('check.record', 'engine', { task: 't1', revision: 1, activation: 'chk-1', command: 'npm test', pass: false, trivial: false, code: 1, signals: [], signature: 'S1', measure: null, files: [], ...diagnosis })
    const [type, who, command] = s.verdict('t1', 'b', 'independent_review', 'fail', ['x'])
    s.ok(type, who, { ...command, ...verdict })
    const found = claimsOf(s.engine.db)
    assert.ok(found.check, 'checkClaim made its claim')
    assert.ok(found.failure, 'failureClaim made its claim')
    return found
  }
  // The check established the product; the review blames the environment: S1 is not the evidence of that.
  const other = run({ origin: 'product', certainty: 'established' }, { origin: 'environment', rationale: 'the data server was unreachable from the sandbox' })
  assert.deepEqual([other.check.conditions.origin, other.check.conditions.signature], ['product', 'S1'], 'the claim of the check keeps its own signature')
  assert.deepEqual([other.failure.conditions.origin, other.failure.conditions.certainty, other.failure.conditions.signature], ['environment', 'judged', null], 'the refusal does not inherit it')
  // The review agrees with what the check established: the signature is evidence of that diagnosis.
  const agree = run({ origin: 'product', certainty: 'established' }, { origin: 'product', rationale: 'the recession constant is in the wrong unit' })
  assert.deepEqual([agree.failure.conditions.origin, agree.failure.conditions.signature], ['product', 'S1'])
  // The check itself was not sure: a review that says the same does not turn the signature into proof.
  const unsure = run({ origin: 'product', certainty: 'uncertain' }, { origin: 'product', rationale: 'the recession constant is in the wrong unit' })
  assert.equal(unsure.failure.conditions.signature, null)
  // A review alone, with no check: no signature can be established, and there is no claim of a check.
  const s = setup()
  s.deliver('t1', 'a', 'x1')
  const [type, who, command] = s.verdict('t1', 'b', 'independent_review', 'fail', ['x'])
  s.ok(type, who, { ...command, origin: 'product', rationale: 'the recession constant is in the wrong unit' })
  const alone = claimsOf(s.engine.db)
  assert.ok(!alone.check, 'no check, no claim of a check')
  assert.equal(alone.failure.conditions.signature, null)
})

test('the certainty of a diagnosis crosses the loop unchanged: the claim made by loop.decide never says more than the check established', () => {
  const run = certainty => {
    const s = setup({ mode: 'agent', agents: ['solo'], tasks: [{ requirements: { verifiability: 'none' } }] })
    s.deliver('t1', 'solo', 'x1')
    s.ok('check.record', 'engine', { task: 't1', revision: 1, activation: 'chk-1', command: 'npm test', pass: false, trivial: false, code: 1, signals: [], signature: 'S9', measure: { pass: 1, fail: 2 }, files: [], origin: 'product', certainty })
    assert.ok(!getClaim(s.engine.db, 'failure-m-t1-1'), 'the refusal claim does not exist before the loop decides')
    const found = next(s.engine.db, 'm', s.view().task('t1'), s.view())
    assert.equal(found.decision.action, 'repair')
    assert.equal(found.decision.diagnosisCertainty, certainty, 'the decision remembers how sure the diagnosis was')
    s.ok('loop.decide', 'engine', { task: 't1', revision: found.revision, decision: found.decision })
    assert.equal(s.engine.events().find(e => e.type === 'loop.decided').payload.diagnosisCertainty, certainty)
    const { check, failure } = claimsOf(s.engine.db)
    assert.ok(check && failure && check.id !== failure.id, 'two distinct claims: the check, and the refusal made by loop.decide')
    return { check, failure }
  }
  const unsure = run('uncertain')
  assert.deepEqual([unsure.failure.conditions.origin, unsure.failure.conditions.certainty], ['product', 'uncertain'])
  assert.match(unsure.failure.text, /Origin: not established\./)
  assert.doesNotMatch(unsure.failure.text, /established\)/, 'an uncertain product origin is never asserted as established')
  const sure = run('established')
  assert.deepEqual([sure.failure.conditions.origin, sure.failure.conditions.certainty, sure.failure.conditions.signature], ['product', 'established', 'S9'])
  assert.match(sure.failure.text, /Origin: product \(established\)\./)
})
