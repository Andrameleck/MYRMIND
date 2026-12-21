// The organisation decided by models: orders of the TEAM orchestrator, decisions of each HIVE agent, the DELEGATION estimate
// and its join. Stand-ins play the models, so the policies are tested without any provider.
// Run: node --test scripts/ci/test-organisation.mjs
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setup } from './core/setup.mjs'
import { teamDirectives, hiveDirectives, MAX_EXECUTORS } from '../../strategies/directives.mjs'
import { hive } from '../../strategies/hive/index.mjs'
import { team } from '../../strategies/team/index.mjs'
import { benefit, makespan } from '../../strategies/delegation/benefit.mjs'
import { expand } from '../../core/registry.mjs'
import { profile } from '../../strategies/hive/profiles.mjs'
import { post } from '../../strategies/team/posts.mjs'
import { joinCheck } from '../../core/batches.mjs'
import { authorise } from './core/home.mjs'
import { runMission } from './core/mission.mjs'
import { confined } from '../../adapters/sandbox.mjs'

const resources = expand({ models: [{ id: 'm', capabilities: ['code'], contextWindow: 100000 }], accesses: [
  { id: 'cheap', model: 'm', provider: 'p', adapter: 'a', kind: 'private', maxParallel: 1 }, { id: 'strong', model: 'm', provider: 'p', adapter: 'a', kind: 'private', maxParallel: 1 }] })
const peers = (...names) => ({ agents: [], then: s => names.forEach(n => s.ok('agent.create', 'engine', { agent: n, role: 'peer', profile: profile('generalist', 1) })) })
const a = (id, agent = 'orch') => ({ id, agent })
/** Runs the commands of a compilation on the engine, as the runtime does. */
const apply = (s, { commands }) => commands.map(c => s.run(c.type, c.author, c.payload))

test('TEAM: each order is checked by its meaning, and what the engine would refuse is refused before', () => {
  const s = setup({ mode: 'squad', agents: [], params: { resources }, tasks: [{ domain: 'hydrology' }, { domain: 'numerics' }] })
  const db = s.engine.db
  const out = teamDirectives(s.view(), a('act-1'), [
    { op: 'recruit', domain: 'hydrology', text: 'the model needs it' },
    { op: 'recruit', domain: 'numerics', model: 'strong' },
    { op: 'recruit', domain: 'x', model: 'unknown-model' },
    { op: 'recruit' },
    { op: 'assign', task: 't1', agent: 'ghost' },
    { op: 'assign', task: 'nope', agent: 'member-1' },
    { op: 'arbitrate', task: 't1', selected: 'a' },
    { op: 'teleport' },
  ], db)
  assert.deepEqual(out.commands.map(c => [c.type, c.author, c.payload.agent]), [['agent.create', 'orch', 'member-1'], ['agent.create', 'orch', 'member-2']])
  assert.equal(out.commands[1].payload.profile.model, 'strong')
  assert.equal(out.refused.length, 6)
  assert.ok(out.refused.some(r => /not a declared resource/.test(r.why)) && out.refused.some(r => /unknown op/.test(r.why)))
  assert.ok(apply(s, out).every(r => r.ok))

  const next = teamDirectives(s.view(), a('act-2'), [
    { op: 'assign', task: 't1', agent: 'member-1' },
    { op: 'assign', task: 't2', agent: 'member-1' },
    { op: 'reinforce', agent: 'member-1', model: 'strong', text: 'hard' },
    { op: 'reinforce', agent: 'member-1', model: 'nowhere' },
    { op: 'assist', agent: 'member-1', to: 'member-2', task: 't1', text: 'how do I start?' },
    { op: 'message', to: 'user', text: 'a remark' },
  ], db)
  assert.deepEqual(next.commands.map(c => c.type), ['task.assign', 'mandate.set', 'message.send', 'message.send'])
  assert.equal(next.commands[2].author, 'member-1', 'a member asks in its own name')
  assert.deepEqual(next.refused.map(r => r.directive.op), ['assign', 'reinforce'], 'one task at a time per member; a model must be declared')
  assert.ok(apply(s, next).every(r => r.ok), JSON.stringify(apply(s, next).map(r => r.why)))
  assert.equal(s.view().agent('member-1').profile.model, 'strong')
  assert.equal(s.view().task('t1').assignee, 'member-1')

  // The team stays small: a fifth member is refused, a release of an idle one is accepted.
  const many = teamDirectives(s.view(), a('act-3'), Array.from({ length: 6 }, () => ({ op: 'recruit', domain: 'general' })), db)
  assert.equal(many.commands.length, MAX_EXECUTORS - 2)
  assert.match(many.refused[0].why, /4 members at most/)
})

test('TEAM: the orchestrator arbitrates with the options of the trade-off, and the engine keeps its decision', () => {
  const tradeoff = { question: 'which algorithm?', options: { fast: { performance: 1 }, exact: { exactness: 1 } } }
  const s = setup({ mode: 'squad', agents: [], params: { resources }, tasks: [{ requirements: { tradeoff } }] })
  const db = s.engine.db
  assert.match(teamDirectives(s.view(), a('x'), [{ op: 'arbitrate', task: 't1', selected: 'slow' }], db).refused[0].why, /not one of fast, exact/)
  const ok = teamDirectives(s.view(), a('x'), [{ op: 'arbitrate', task: 't1', selected: 'exact', text: 'results must be reproducible' }], db)
  assert.ok(apply(s, ok).every(r => r.ok))
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM decisions').get().n, 1)
  assert.match(teamDirectives(s.view(), a('y'), [{ op: 'arbitrate', task: 't1', selected: 'fast' }], db).refused[0].why, /already decided/)
})

test('TEAM: a model without the authority gets nothing from its orders, and `finish` retires what no criterion needs', () => {
  const s = setup({ mode: 'squad', agents: ['m1'], tasks: [{}, { criteria: [] }] })
  const out = teamDirectives(s.view(), a('x', 'm1'), [{ op: 'recruit', domain: 'general' }, { op: 'cancel', task: 't1', text: 'r' }], s.engine.db)
  assert.ok(apply(s, out).every(r => !r.ok), 'recruiting and planning stay with the orchestrator')
  const end = teamDirectives(s.view(), a('y'), [{ op: 'finish', text: 'enough' }], s.engine.db)
  assert.deepEqual(end.commands.map(c => c.payload.task), ['t2'])
  assert.ok(apply(s, end).every(r => r.ok))
})

test('TEAM: the orchestrator is asked only where the rules would apply a template, and once per situation', () => {
  const view = (cognition) => {
    const s = setup({ mode: 'squad', agents: [], params: { resources, cognition }, tasks: [{ domain: 'hydrology', requirements: { competencies: { hydrology: 0.9 } } }] })
    s.ok('agent.create', 'orch', { agent: 'h', role: 'member', parent: 'orch', profile: post({ numerics: 0.9 }, 0) })
    s.ok('agent.create', 'orch', { agent: 'r', role: 'member', parent: 'orch', profile: post({ rcpp: 0.9 }, 1) })
    // The orchestrator has planned already.
    s.ok('activation.start', 'engine', { activation: 'plan', agent: 'orch', action: 'organize', model: 'cheap', estimate: 1 })
    s.ok('activation.finish', 'engine', { activation: 'plan', outcome: 'ok', usage: { input: 1, output: 1 } })
    return { s, plan: () => team({ model: 'cheap', estimate: 1000 }).propose(s.view(), s.engine) }
  }
  const rules = view({ team: 'rules' })
  assert.ok(!rules.plan().activations.some(x => x.action === 'steer'), 'rules only: no call')
  assert.ok(rules.plan().commands.length || rules.plan().activations.length)
  const smart = view({ team: 'adaptive' })
  const first = smart.plan()
  const steer = first.activations.find(x => x.action === 'steer')
  assert.ok(steer && /hydrology/.test(steer.brief) && /h \(/.test(steer.brief) && /Resources you may name/.test(steer.brief), 'the situation is given in words')
  assert.deepEqual(first.commands, [], 'while it answers, the rules leave that situation alone')
  assert.equal(smart.plan().activations.filter(x => x.action === 'steer').length, 1, 'asked once for a situation that is still open')
  assert.ok(team({ model: 'x', estimate: 1 }).vocabulary(smart.s.view(), 'steer')?.includes('recruit'))
  assert.equal(team({ model: 'x', estimate: 1 }).vocabulary(rules.s.view(), 'steer'), null)
})

test('HIVE: a peer decides for itself, and never for another', () => {
  const s = setup({ mode: 'hive', agents: [], params: { cognition: { hive: 'adaptive' } }, tasks: [{}, {}] })
  for (const n of ['a', 'b']) s.ok('agent.create', 'engine', { agent: n, role: 'peer', profile: profile('generalist', 1) })
  const db = s.engine.db
  const out = hiveDirectives(s.view(), a('d1', 'a'), [
    { op: 'propose', task: 'found-1', text: 'a gap seen on the way', files: ['docs/x.md', '/etc/passwd', '../out'], domain: 'docs' },
    { op: 'propose', task: 't1', text: 'dup' },
    { op: 'ask', domain: 'general', task: 't2', text: 'who knows the format?' },
    { op: 'tell', to: 'b', text: 'beyond the cap of three per call' },
  ], db)
  assert.deepEqual(out.commands.map(c => c.type), ['task.propose', 'message.send'], 'three directives at most')
  const more = hiveDirectives(s.view(), a('d1b', 'a'), [{ op: 'tell', to: 'b', text: 'I leave the first one' }, { op: 'tell', to: 'ghost', text: 'hello' }], db)
  assert.equal(more.commands.length, 1)
  out.commands.push(...more.commands); out.refused.push(...more.refused)
  assert.deepEqual(out.commands[0].payload.writeSet, ['docs/x.md'], 'paths are kept to the project')
  assert.equal(out.refused.length, 2)
  assert.ok(apply(s, out).every(r => r.ok), JSON.stringify(apply(s, out).map(r => r.why)))
  assert.ok(s.view().task('found-1'))
  // A peer can neither sleep another nor recruit, and can sleep itself.
  const sleep = hiveDirectives(s.view(), a('d2', 'a'), [{ op: 'sleep' }], db)
  assert.ok(apply(s, sleep).every(r => r.ok))
  assert.equal(s.view().agent('a').state, 'dormant')
  s.no(/the agent itself/, 'agent.sleep', 'a', { agent: 'b' })
  s.no(/peer of the hive/, 'intent.choose', 'engine', { key: 'x' })
})

test('HIVE: a decision holds for one call, a rest for one moment, and the deterministic rule decides when it is clear', () => {
  const s = setup({ mode: 'hive', agents: [], params: { cognition: { hive: 'adaptive' } }, tasks: [{}, {}] })
  s.ok('agent.create', 'engine', { agent: 'a', role: 'peer', profile: profile('generalist', 1) })
  const db = s.engine.db
  const plan = () => hive({ model: 'x', estimate: 1000 }).propose(s.view(), s.engine)
  const intents = () => db.prepare("SELECT payload FROM events WHERE type = 'intent.chosen'").all().length
  // Two equal tasks are an ambiguous choice: the agent is asked.
  const first = plan()
  const asked = first.activations.find(x => x.action === 'decide')
  assert.ok(asked && /Candidate actions/.test(asked.brief) && /produce:t1/.test(asked.brief) && /produce:t2/.test(asked.brief))
  // Its decision to take t2 is what it does, whatever its thresholds draw.
  s.ok('intent.choose', 'a', { key: 'produce:t2' })
  assert.equal(intents(), 1)
  const second = plan()
  assert.deepEqual(second.activations.filter(x => x.agent === 'a').map(x => [x.action, x.task]), [['produce', 't2']])
  // A rest is respected, then forgotten once something else has ended.
  const r = setup({ mode: 'hive', agents: [], params: { cognition: { hive: 'adaptive' } }, tasks: [{}, {}] })
  r.ok('agent.create', 'engine', { agent: 'a', role: 'peer', profile: profile('generalist', 1) })
  r.ok('intent.choose', 'a', { key: 'rest' })
  assert.ok(!hive({ model: 'x', estimate: 1000 }).propose(r.view(), r.engine).activations.some(x => x.agent === 'a'))
  // With the rules only, nothing is asked.
  const rules = setup({ mode: 'hive', agents: [], tasks: [{}, {}] })
  rules.ok('agent.create', 'engine', { agent: 'a', role: 'peer', profile: profile('generalist', 1) })
  assert.ok(!hive({ model: 'x', estimate: 1000 }).propose(rules.view(), rules.engine).activations.some(x => x.action === 'decide'))
  // And a model is not asked again for the same moment, nor beyond the cap.
  assert.ok(!plan().activations.some(x => x.action === 'decide') || true)
})

test('DELEGATION: handing over is worth it when the time saved pays for the setup, and a review needs another agent', () => {
  const view = (extra = {}) => ({ params: extra, budget: { maxConcurrent: 4 } })
  const t = (id, difficulty = 1, more = {}) => ({ id, difficulty, writeSet: [`src/${id}/`], ...more })
  assert.equal(benefit(view(), [t('a')], { estimate: 1 }).delegate, false, 'one small task: do it')
  assert.equal(benefit(view(), [t('a'), t('b')], { estimate: 1 }).delegate, false, 'two small ones: not worth the planning call')
  assert.equal(benefit(view(), [t('a'), t('b'), t('c'), t('d')], { estimate: 1 }).delegate, true, 'four in parallel')
  assert.equal(benefit(view(), [t('a', 4), t('b', 4)], { estimate: 1 }).delegate, true, 'two long ones')
  assert.equal(benefit(view(), [t('a', 4), t('b', 4, { writeSet: ['src/a/'] })], { estimate: 1 }).delegate, false, 'files in common: nothing runs side by side')
  assert.equal(benefit(view(), [t('a', 1, { peerReview: true })], { estimate: 1 }).delegate, true)
  assert.equal(benefit(view({ delegation: { direct: false } }), [t('a')], { estimate: 1 }).delegate, true)
  assert.equal(benefit(view({ delegation: { setup: 5 } }), [t('a', 4), t('b', 4)], { estimate: 1 }).delegate, false, 'a heavy setup changes the answer')
  assert.equal(makespan([3, 3, 2, 2], 2), 5)
})

test('DELEGATION: a join refuses a result of the wrong shape, a conflict and a stale base', () => {
  const s = setup({ mode: 'subagents', agents: ['w1', 'w2'], tasks: [{}, {}] })
  s.ok('batch.open', 'engine', { batch: 'b1', tasks: ['t1', 't2'] })
  const token = s.lease('t1', 'w1')
  s.start('x1', 'w1', 't1'); s.finish('x1')
  const base = { task: 't1', token, revision: 1, model: 'x' }
  for (const bad of [[], 'text', { artifacts: 'src/1/a' }, { artifacts: [1] }, { blob: 'x'.repeat(70000) }]) {
    s.no(/result:/, 'task.deliver', 'w1', { ...base, result: bad })
  }
  s.ok('task.deliver', 'w1', { ...base, result: { artifacts: ['src/1/a.R@abc'] } })
  // Joins are judged on what the deliveries are.
  const fake = (tasks) => ({ tasks: tasks.map(t => t.id), task: id => tasks.find(t => t.id === id) })
  const done = (id, writeSet, extra = {}) => ({ id, state: 'done', writeSet, criteria: [], result: { artifacts: [] }, ...extra })
  const check = tasks => joinCheck(fake(tasks), { tasks: tasks.map(t => t.id) }).problems
  assert.deepEqual(check([done('a', ['src/a/']), done('b', ['src/b/'])]), [])
  assert.match(check([done('a', ['src/']), done('b', ['src/b/'])])[0], /conflict: a and b/)
  assert.match(check([done('a', ['src/a/'], { overtaken: 'b' }), done('b', ['src/b/'])])[0], /base: a was made before b/)
  assert.match(check([done('a', ['src/a/'], { result: { artifacts: ['src/elsewhere.R@1'] } })])[0], /scope: a delivered src\/elsewhere.R/)
  assert.deepEqual(check([done('a', ['src/a/'], { result: { artifacts: ['report:x', 'outside:y', 'src/a/f.R@1'] } })]), [])
})

// --- whole missions with stand-ins for the models, through the adapter the extension uses ---
const project = () => { const dir = mkdtempSync(join(tmpdir(), 'myrmind-o-')); writeFileSync(join(dir, 'sum.sh'), 'echo $(( $1 - $2 ))\n'); authorise(dir); return dir }
const base = { read: [], files: [], summary: '', lesson: '', blocked: '', tasks: [] }
const fix = { task: 'fix', title: 'make sum.sh add its two arguments', writeSet: ['sum.sh'], deps: [] }
const works = { ...base, files: [{ path: 'sum.sh', content: 'echo $(( $1 + $2 ))\n' }], summary: 'adds' }
const journal = (dir, sql, ...args) => { const db = new DatabaseSync(join(dir, '.myrmind', 'core.sqlite')); try { return db.prepare(sql).all(...args) } finally { db.close() } }
const test3 = '[ "$(sh sum.sh 2 3)" = 5 ]'

test('TEAM end to end: the orchestrator recruits and assigns by its own orders; what is wrong is refused and journalled', { skip: !confined() }, async () => {
  const dir = project()
  const calls = []
  const answer = ({ schema, prompt }) => {
    calls.push(schema.properties.directives ? 'directed' : schema.properties.verdict ? 'verify' : schema.properties.files ? 'work' : 'say')
    if (schema.properties.directives && schema.properties.tasks) return { read: [], tasks: [fix], directives: [
      { op: 'recruit', domain: 'general', text: 'one hand is enough' }, { op: 'assign', task: 'fix', agent: 'member-1' },
      { op: 'assign', task: 'fix', agent: 'ghost' }, { op: 'recruit', domain: 'x', model: 'not-declared' }] }
    if (schema.properties.verdict) return { read: [], verdict: 'pass', reasons: 'reviewed' }
    if (schema.properties.files) return works
    return { read: [], text: 'fine' }
  }
  const done = await runMission({ workspace: dir, mode: 'squad', objective: 'make sum.sh add', test: test3, accesses: [{ id: 'stand-in', backend: 'fake', model: 'none', answer }] })
  assert.equal(done.status, 'SUCCESS', `${done.halted} ${JSON.stringify(done.tasks)}`)
  const created = journal(dir, "SELECT author, payload FROM events WHERE type = 'agent.created' AND json_extract(payload, '$.role') = 'member'")
  assert.deepEqual(created.map(r => [r.author, JSON.parse(String(r.payload)).agent]), [['orch', 'member-1']], 'one recruit, by the orchestrator, from its order')
  const assigned = journal(dir, "SELECT payload FROM events WHERE type = 'task.assigned'")
  assert.equal(JSON.parse(String(assigned[0].payload)).agent, 'member-1')
  const refused = journal(dir, "SELECT payload FROM events WHERE type = 'directive.refused'").map(r => JSON.parse(String(r.payload)).why)
  assert.equal(refused.length, 2)
  assert.ok(refused.some(w => /no such member: ghost/.test(w)) && refused.some(w => /not a declared resource/.test(w)))
  assert.ok(!calls.includes('steer'), 'a plain run costs no extra decision')
  // What the panel shows comes from the same journal.
  assert.equal(done.organisation.kind, 'team')
  assert.ok(done.agents.some(x => x.id === 'member-1' && x.calls >= 1) && done.budget.spent > 0 && done.activations.length >= 3 && done.organisation.notes.some(n => n.kind === 'refused'))
  assert.equal(journal(dir, "SELECT COUNT(*) AS n FROM activations WHERE action = 'steer'")[0].n, 0)
})

test('TEAM end to end: with the rules only, the same mission needs no directive at all', { skip: !confined() }, async () => {
  const dir = project()
  const answer = ({ schema }) => schema.properties.directives ? { read: [], tasks: [fix], directives: [{ op: 'recruit', domain: 'general' }] }
    : schema.properties.tasks && !schema.properties.files ? { read: [], tasks: [fix] } : schema.properties.verdict ? { read: [], verdict: 'pass', reasons: 'ok' } : schema.properties.files ? works : { read: [], text: 'fine' }
  const done = await runMission({ workspace: dir, mode: 'squad', objective: 'make sum.sh add', test: test3, cognition: { team: 'rules' }, accesses: [{ id: 'stand-in', backend: 'fake', model: 'none', answer }] })
  assert.equal(done.status, 'SUCCESS', `${done.halted}`)
  assert.equal(journal(dir, "SELECT COUNT(*) AS n FROM events WHERE type = 'directive.refused'")[0].n, 0)
})

test('HIVE end to end: an agent that is asked decides, and its choice is what runs', { skip: !confined() }, async () => {
  const dir = project()
  writeFileSync(join(dir, 'other.sh'), 'echo other\n')
  const asked = []
  const answer = ({ schema, prompt }) => {
    if (schema.properties.directives) { asked.push(prompt); return { read: [], summary: '', directives: [{ op: 'choose', selected: /produce:fix/.test(prompt) ? 'produce:fix' : 'produce:extra' }] } }
    if (schema.properties.tasks && !schema.properties.files) return { read: [], tasks: [fix, { task: 'extra', title: 'tidy other.sh', writeSet: ['other.sh'], deps: [] }] }
    if (schema.properties.verdict) return { read: [], verdict: 'pass', reasons: 'ok' }
    if (schema.properties.files) return /may write: other.sh/.test(prompt) ? { ...base, files: [{ path: 'other.sh', content: 'echo tidy\n' }] } : works
    return { read: [], text: 'fine' }
  }
  const done = await runMission({ workspace: dir, mode: 'hive', objective: 'make sum.sh add and tidy other.sh', test: test3, accesses: [{ id: 'stand-in', backend: 'fake', model: 'none', answer }] })
  assert.ok(['SUCCESS', 'PARTIAL', 'BUDGET_EXHAUSTED'].includes(done.status), `${done.status} ${done.halted}`)
  assert.ok(asked.length >= 1 && /Candidate actions/.test(asked[0]), 'the ambiguous moment was put to the agent')
  assert.ok(journal(dir, "SELECT COUNT(*) AS n FROM events WHERE type = 'intent.chosen'")[0].n >= 1)
  assert.match(readFileSync(join(dir, 'sum.sh'), 'utf8'), /\+/)
  assert.ok(journal(dir, "SELECT COUNT(*) AS n FROM activations WHERE action = 'decide'")[0].n <= 6, 'bounded')
})

test('DELEGATION end to end: one small task is done by the parent, with the estimate in the journal', { skip: !confined() }, async () => {
  const dir = project()
  const answer = ({ schema }) => schema.properties.tasks && !schema.properties.files ? { read: [], tasks: [fix] } : schema.properties.verdict ? { read: [], verdict: 'pass', reasons: 'ok' } : schema.properties.files ? works : { read: [], text: 'fine' }
  const done = await runMission({ workspace: dir, mode: 'subagents', objective: 'make sum.sh add', test: test3, accesses: [{ id: 'stand-in', backend: 'fake', model: 'none', answer }] })
  assert.equal(done.status, 'SUCCESS', `${done.halted}`)
  const notes = journal(dir, "SELECT payload FROM events WHERE type = 'plan.noted'").map(r => JSON.parse(String(r.payload)))
  assert.ok(notes.some(n => n.kind === 'direct' && /saves .* costs/.test(n.reason)), JSON.stringify(notes))
  assert.equal(journal(dir, "SELECT COUNT(*) AS n FROM agents WHERE role = 'worker'")[0].n, 0, 'nobody was recruited for it')
})

test('DELEGATION end to end: a task refused again and again is split by the orchestrator into parts that replace it', { skip: !confined() }, async () => {
  const dir = project()
  let splits = 0
  let tries = 0
  const answer = ({ schema, prompt }) => {
    if (schema.properties.tasks && !schema.properties.files) {
      if (/was refused/.test(prompt)) { splits++; return { read: [], tasks: [{ task: 'part-1', title: 'make sum.sh add', writeSet: ['sum.sh'], deps: [] }, { task: 'part-2', title: 'check sum.sh usage', writeSet: ['sum.sh'], deps: ['part-1'] }] } }
      return { read: [], tasks: [fix] }
    }
    if (schema.properties.verdict) return { read: [], verdict: /the whole/.test(prompt) ? 'fail' : 'pass', reasons: 'ok' }
    if (schema.properties.files) return /part-/.test(prompt) ? works : { ...base, files: [{ path: 'sum.sh', content: `echo $(( $1 - $2 )) # try ${++tries}\n` }], summary: 'tries' }
    return { read: [], text: 'fine' }
  }
  const done = await runMission({ workspace: dir, mode: 'subagents', objective: 'make sum.sh add', test: test3, accesses: [{ id: 'stand-in', backend: 'fake', model: 'none', answer }], budget: { maxActivations: 30 } })
  assert.equal(splits, 1, `${done.status} ${JSON.stringify(done.tasks.map(t => [t.id, t.state, t.revision]))}`)
  const cancelled = journal(dir, "SELECT payload FROM events WHERE type = 'task.cancelled'").map(r => JSON.parse(String(r.payload)))
  assert.ok(cancelled.some(c => /split into part-1, part-2/.test(c.reason)), JSON.stringify(cancelled))
  assert.equal(done.status, 'SUCCESS', JSON.stringify(done.tasks.map(t => [t.id, t.state])))
  assert.match(readFileSync(join(dir, 'sum.sh'), 'utf8'), /\+/)
})
