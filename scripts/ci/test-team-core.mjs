// The team strategy (phase 6): organisational authority, posts built on demand, mandates, eligibility, debate and
// arbitration, horizontal help and review, transfer, reorganisation. Fictitious agents. Run: node --test scripts/ci/test-team-core.mjs
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { setup } from './core/setup.mjs'
import { simulate } from '../../sim/run.mjs'
import { coverage, directory, ineligibility, level, overlapIndex, score } from '../../core/competency.mjs'
import { PRIORITIES, post, preferred } from '../../strategies/team/posts.mjs'

const of = (journal, type) => journal.filter(e => e.type === type)
const hydrology = post({ hydrology: 0.85 }, 0)
const rcpp = post({ rcpp: 0.85 }, 1)

/** A team mission with two posts and one task asking for hydrology. */
function team() {
  const s = setup({ mode: 'squad', agents: [], tasks: [{ title: 'recession model', domain: 'hydrology', writeSet: ['src/a/'], requirements: { competencies: { hydrology: 0.7 } } }] })
  s.ok('agent.create', 'orch', { agent: 'h', role: 'member', parent: 'orch', profile: hydrology })
  s.ok('agent.create', 'orch', { agent: 'r', role: 'member', parent: 'orch', profile: rcpp })
  return s
}

test('posts overlap partly, weigh criteria differently, and together cover more than one of them', () => {
  const j = overlapIndex(hydrology.competencies, rcpp.competencies)
  assert.ok(j > 0 && j < 1, `${j}`)
  assert.notDeepEqual(PRIORITIES.scientist, PRIORITIES.optimiser)
  const options = { fast: { performance: 1, exactness: 0.4 }, exact: { exactness: 1, performance: 0.2 } }
  assert.equal(preferred(options, PRIORITIES.scientist), 'exact')
  assert.equal(preferred(options, PRIORITIES.optimiser), 'fast')
})

test('authority and mandate: only the orchestrator organises, and only an eligible member is given a task', () => {
  const s = team()
  s.no(/only the orchestrator/, 'task.propose', 'h', { task: 'more' })
  s.no(/only the orchestrator assigns/, 'task.assign', 'h', { task: 't1', agent: 'h' })
  s.no(/not assigned/, 'task.lease', 'engine', { task: 't1', agent: 'h' })
  // A weak estimate is not a prohibition: it shows in the score.
  const [task, view0] = [s.view().task('t1'), s.view()]
  assert.ok(score(s.engine.db, view0, view0.agent('h'), task) > score(s.engine.db, view0, view0.agent('r'), task))
  assert.equal(ineligibility(s.engine.db, view0.agent('r'), task), null)
  s.ok('mandate.set', 'orch', { agent: 'h', scope: ['docs/'] })
  s.no(/does not cover/, 'task.assign', 'orch', { task: 't1', agent: 'h' })
  s.ok('mandate.set', 'orch', { agent: 'h', scope: ['src/'] })
  s.ok('task.assign', 'orch', { task: 't1', agent: 'h' })
  s.ok('task.lease', 'engine', { task: 't1', agent: 'h' })
  s.no(/can not be assigned/, 'task.assign', 'orch', { task: 't1', agent: 'r' })
  const view = s.view()
  assert.equal(view.agent('h').profile.mandate.version, 3)
  const covered = coverage(s.engine.db, view.agents.filter(a => a.role === 'member'), { hydrology: 0.8, rcpp: 0.8 })
  assert.equal(covered, 1)
  assert.ok(level(s.engine.db, view.agent('h'), 'hydrology') >= 0.85)
})

test('only a strict competence forbids; required, declared and observed stay apart', () => {
  const s = setup({ mode: 'squad', agents: [], tasks: [{ domain: 'hydrology', writeSet: ['src/a/'], requirements: { competencies: { hydrology: 0.7 }, strictCompetencies: ['hydrology'] } }] })
  s.ok('agent.create', 'orch', { agent: 'h', role: 'member', parent: 'orch', profile: hydrology })
  s.ok('agent.create', 'orch', { agent: 'r', role: 'member', parent: 'orch', profile: rcpp })
  s.no(/strict competence/, 'task.assign', 'orch', { task: 't1', agent: 'r' })
  s.ok('task.assign', 'orch', { task: 't1', agent: 'h' })
  const [entry] = directory(s.engine.db, s.view())
  assert.deepEqual(entry.required, { hydrology: 0.85 })
  assert.equal(entry.declared.hydrology, 0.85)
  assert.deepEqual(entry.observed, {})
  s.deliver('t1', 'h', 'a1')
  // A refusal counts against the model only when the reviewer blames the product and argues it (issue #2); the bare refusal is recorded, not counted.
  const [type, who, refusal] = s.verdict('t1', 'r', 'independent_review', 'fail')
  s.ok(type, who, { ...refusal, origin: 'product', rationale: 'the recession constant is applied to the wrong unit' })
  const [after] = directory(s.engine.db, s.view())
  assert.deepEqual(after.observed.hydrology, { n: 1, successes: 0 })
  assert.equal(after.declared.hydrology, 0.85)
  assert.ok(after.estimate.hydrology < entry.estimate.hydrology)
})

test('a transfer revokes the lease first; an archived member takes nothing more', () => {
  const s = team()
  s.ok('mandate.set', 'orch', { agent: 'h', scope: ['src/'] })
  s.ok('agent.create', 'orch', { agent: 'h2', role: 'member', parent: 'orch', profile: hydrology })
  s.ok('task.assign', 'orch', { task: 't1', agent: 'h' })
  s.ok('task.lease', 'engine', { task: 't1', agent: 'h' })
  const old = s.view().task('t1').lease.token
  s.ok('task.transfer', 'orch', { task: 't1', agent: 'h2', reason: 'overloaded' })
  assert.equal(s.view().task('t1').lease, null)
  assert.equal(s.view().task('t1').assignee, 'h2')
  s.no(/./, 'task.deliver', 'h', { task: 't1', revision: 1, token: old, model: 'm', result: {} })
  s.ok('agent.archive', 'orch', { agent: 'h' })
  s.no(/archived/, 'task.assign', 'orch', { task: 't1', agent: 'h' })
})

test('a decision needs options, criteria and evidence, and goes to the wiki with its dissent', () => {
  const s = team()
  const decision = { decision: 'd1', task: 't1', question: 'which design', options: ['a', 'b'], criteria: ['exactness'], constraints: [], selected: 'a', dissent: ['r preferred b'], evidence: ['bench-1'] }
  s.no(/records decisions/, 'decision.record', 'h', decision)
  s.no(/at least two/, 'decision.record', 'orch', { ...decision, selected: 'c' })
  s.no(/evidence/, 'decision.record', 'orch', { ...decision, evidence: [] })
  s.ok('decision.record', 'orch', decision)
  s.no(/already recorded/, 'decision.record', 'orch', decision)
  const claim = s.engine.db.prepare("SELECT * FROM claims WHERE kind = 'decision'").get()
  assert.match(String(claim.text), /Dissent: r preferred b/)
})

test('the team starts with its orchestrator, recruits for needs, argues, helps, reviews and disbands', async () => {
  const seen = { recruits: 0, transfers: 0, requests: 0, informs: 0, challenges: 0, decisions: 0, dissent: 0, archived: 0 }
  for (let seed = 1; seed <= 12; seed++) {
    const { journal, engine, mission } = await simulate('squad', { seed, shape: 'interdisciplinary', peerShare: 0.3 })
    const created = of(journal, 'agent.created').map(e => e.payload)
    assert.equal(created[0].role, 'orchestrator')
    const executors = created.length - 1
    assert.ok(executors >= 2, 'posts are created')
    const view = engine.view(mission)
    assert.ok(view.agents.filter(a => a.role === 'member' && a.state !== 'archived').length <= 4)
    // The orchestrator plans; it never produces nor reviews.
    assert.deepEqual([...new Set(of(journal, 'activation.started').filter(e => e.payload.agent === 'orch').map(e => e.payload.action))], ['organize'])
    // Every production is done by the member the task was given to; no one accepts its own delivery.
    for (const e of of(journal, 'task.accepted')) if (e.payload.method === 'independent_review') assert.notEqual(e.payload.reviewer, view.task(e.payload.task).producer)
    seen.recruits += executors
    seen.transfers += of(journal, 'task.assigned').length
    for (const e of of(journal, 'message.sent')) {
      if (e.payload.intent === 'REQUEST') { seen.requests++; assert.notEqual(e.payload.from ?? e.author, 'orch') }
      if (e.payload.intent === 'INFORM') seen.informs++
      if (e.payload.intent === 'CHALLENGE') seen.challenges++
    }
    seen.decisions += of(journal, 'decision.recorded').length
    seen.dissent += of(journal, 'decision.recorded').filter(e => e.payload.dissent.length).length
    seen.archived += of(journal, 'agent.state').filter(e => e.payload.state === 'archived').length
    // Only the budget may refuse something: the team never asks for what its rules forbid.
    for (const e of of(journal, 'command.rejected')) assert.match(e.payload.why, /^budget/, `seed ${seed}`)
    engine.close()
  }
  for (const [name, n] of Object.entries(seen)) assert.ok(n > 0, `${name}: ${JSON.stringify(seen)}`)
})

test('debate and organisation are costs with no effect unless a hypothesis gives them one', async () => {
  const total = async (world, params) => {
    const sum = { correct: 0, weightedTokens: 0, revisions: 0 }
    for (let seed = 1; seed <= 12; seed++) {
      const { metrics, engine } = await simulate('squad', { seed, shape: 'interdisciplinary', params }, { world })
      for (const key of Object.keys(sum)) sum[key] += Number(metrics[key])
      engine.close()
    }
    return sum
  }
  const debated = await total({}, {})
  const silent = await total({}, { debate: false })
  assert.equal(debated.correct, silent.correct)
  assert.ok(debated.weightedTokens > silent.weightedTokens, 'a debate costs calls')
  assert.ok((await total({ debateGain: 3 }, {})).revisions < debated.revisions)
  assert.ok((await total({ coordinationFactor: 1 }, {})).weightedTokens > debated.weightedTokens, 'planning can be priced')
})
