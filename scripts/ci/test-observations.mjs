// Observations of competence (issue #2): only admissible results enter an estimate; the others stay on record, with their provenance and the reason.
// No model call: the engine is driven by commands, as the other core tests do.
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setup } from './core/setup.mjs'
import { replay } from '../../core/engine.mjs'
import { dump, openDb, SCHEMA_VERSION } from '../../core/db.mjs'
import { apply } from '../../core/state.mjs'
import { migrate } from '../../core/migrate.mjs'
import { admissibility, judgedOrigin, observations, originOfChecks, proofOf, REASONS, RULE } from '../../core/observations.mjs'
import { level, directory } from '../../core/competency.mjs'
import { admissibleVerdicts } from '../../core/measures.mjs'
import { decide } from '../../core/routing.mjs'
import { competence } from '../../core/agents.mjs'

const agent = { id: 'a', profile: { competencies: { hydrology: 0.8 } } }

test('the rule: a self-evaluation, an unverified verdict and a failure that is not the model\'s do not count; a verified result and a judged or established product failure do', () => {
  const rule = (ok, proof, origin = null, twin = false, certainty = 'established') => admissibility({ ok, proof, origin, certainty }, { twin })
  assert.deepEqual(rule(true, 'engine-check'), { counted: true, reason: null })
  assert.deepEqual(rule(true, 'independent-review'), { counted: true, reason: null })
  assert.deepEqual(rule(true, 'user'), { counted: true, reason: null })
  assert.deepEqual(rule(false, 'independent-review', 'product'), { counted: true, reason: null })
  assert.deepEqual(rule(false, 'engine-check', 'product'), { counted: true, reason: null })
  assert.equal(rule(false, 'independent-review', 'product', false, 'uncertain').reason, REASONS.uncertain, 'a product origin that is not established does not count against the model')
  assert.equal(rule(false, 'engine-check', 'product', false, null).reason, REASONS.uncertain)
  assert.equal(rule(true, 'self').reason, REASONS.self)
  assert.equal(rule(false, 'self', 'product').reason, REASONS.self)
  assert.equal(rule(true, 'unknown').reason, REASONS.unverified)
  assert.equal(rule(false, 'engine-check', 'environment').reason, REASONS.environment)
  assert.equal(rule(false, 'engine-check', 'permission').reason, REASONS.permission)
  assert.equal(rule(false, 'engine-check', 'timeout').reason, REASONS.interrupted)
  assert.equal(rule(false, 'engine-check', 'unknown').reason, REASONS.unknown)
  assert.equal(rule(false, 'engine-check', null).reason, REASONS.unknown, 'no origin recorded is an unknown origin, never a product failure')
  assert.equal(rule(true, 'engine-check', null, true).reason, REASONS.twin)
  assert.deepEqual([proofOf('test'), proofOf('independent_review'), proofOf('user'), proofOf('self'), proofOf('x')], ['engine-check', 'independent-review', 'user', 'self', 'unknown'])
})

/** One agent, one task per case; the verdict of each is given with the way the engine would have reached it. */
function world() {
  const s = setup({ mode: 'hive', agents: ['a', 'b'], tasks: Array.from({ length: 19 }, () => ({ domain: 'hydrology' })) })
  let n = 0
  const check = (task, checks) => {
    const revision = s.view().task(task).revision
    for (const c of checks) s.ok('check.record', 'engine', { task, revision, activation: `chk-${++n}`, command: 'npm test', pass: false, trivial: false, code: 1, signals: [], signature: 'sig', measure: { pass: 1, fail: 1 }, ...c })
  }
  const verdict = (task, author, method, pass, checks = [], extra = {}) => { s.deliver(task, 'a', `act-${task}`); check(task, checks); const [type, who, command] = s.verdict(task, author, method, pass); s.ok(type, who, { ...command, ...extra }) }
  return { s, verdict }
}
const failed = origin => ({ origin, certainty: 'established' })
const blame = (origin, rationale = 'the integration test shows the recession constant is applied to the wrong unit') => ({ origin, rationale })

function cases() {
  const w = world()
  w.verdict('t1', 'a', 'self', 'pass')
  w.verdict('t2', 'a', 'self', 'fail')
  w.verdict('t3', 'b', 'independent_review', 'pass')
  w.verdict('t4', 'b', 'independent_review', 'fail', [], blame('product')) // an argued review that finds a defect of the product
  w.verdict('t5', 'engine', 'test', 'fail', [failed('environment')])
  w.verdict('t6', 'engine', 'test', 'fail', [failed('permission')])
  w.verdict('t7', 'engine', 'test', 'fail', [failed('timeout')])
  w.verdict('t8', 'engine', 'test', 'fail') // no diagnosis at all
  w.verdict('t9', 'engine', 'test', 'fail', [failed('product')])
  w.verdict('t10', 'engine', 'test', 'pass')
  w.verdict('t11', 'user', 'user', 'pass')
  w.verdict('t12', 'user', 'user', 'fail') // a refusal by the person, no cause stated
  w.verdict('t13', 'engine', 'test', 'fail', [failed('product'), failed('environment')]) // disagreeing diagnoses
  w.verdict('t14', 'engine', 'test', 'fail', [{ origin: 'unknown', certainty: 'uncertain' }])
  w.verdict('t15', 'b', 'independent_review', 'fail', [], blame('environment', 'the build tool is missing on this machine, nothing to do with the code'))
  w.verdict('t16', 'b', 'independent_review', 'fail', [], blame('product', 'bad')) // blames the product without an argument
  w.verdict('t17', 'b', 'independent_review', 'fail', [failed('environment')], blame('product')) // the engine established an environment failure of the same revision
  w.verdict('t18', 'b', 'independent_review', 'fail') // a refusal with no statement of cause
  w.verdict('t19', 'user', 'user', 'fail', [], blame('product')) // the person refuses and argues a defect
  return w.s
}

test('each verdict leaves an observation with its proof, its origin and whether it counts; none is dropped', () => {
  const s = cases()
  const rows = Object.fromEntries(observations(s.engine.db).map(o => [o.task, o]))
  assert.equal(Object.keys(rows).length, 19, 'every verdict is on record')
  const expect = {
    t1: [false, REASONS.self], t2: [false, REASONS.self], t3: [true, null], t4: [true, null], t5: [false, REASONS.environment], t6: [false, REASONS.permission], t7: [false, REASONS.interrupted],
    t8: [false, REASONS.unknown], t9: [true, null], t10: [true, null], t11: [true, null], t12: [false, REASONS.unknown], t13: [false, REASONS.unknown], t14: [false, REASONS.unknown],
    t15: [false, REASONS.environment], t16: [false, REASONS.uncertain], t17: [false, REASONS.unknown], t18: [false, REASONS.unknown], t19: [true, null],
  }
  for (const [task, [counted, reason]] of Object.entries(expect)) assert.deepEqual([rows[task].counted, rows[task].excluded], [counted, reason], task)
  assert.deepEqual([rows.t4.proof, rows.t4.origin, rows.t4.certainty], ['independent-review', 'product', 'judged'])
  assert.deepEqual([rows.t15.origin, rows.t15.certainty], ['environment', 'judged'], 'a reviewer may say it is the environment')
  assert.deepEqual([rows.t16.origin, rows.t16.certainty], ['product', 'uncertain'], 'blame without argument stays uncertain')
  assert.deepEqual([rows.t17.origin, rows.t17.certainty], ['unknown', 'uncertain'], 'an established environment failure outweighs a claim against the product')
  assert.deepEqual([rows.t12.origin, rows.t12.certainty], ['unknown', 'uncertain'], 'a refusal by the person does not say why')
  assert.deepEqual([rows.t19.proof, rows.t19.origin, rows.t19.certainty], ['user', 'product', 'judged'])
  assert.deepEqual([rows.t5.proof, rows.t5.origin, rows.t5.certainty], ['engine-check', 'environment', 'established'])
  assert.deepEqual([rows.t8.origin, rows.t8.certainty], ['unknown', 'uncertain'], 'an origin that was not established stays unknown')
  assert.deepEqual([rows.t13.origin, rows.t13.certainty], ['unknown', 'uncertain'], 'diagnoses that disagree are not averaged into a certainty')
  assert.ok(rows.t3.activation && rows.t10.activation, 'the verification is named, so that its cost can be read apart')
  assert.ok(Object.values(rows).every(o => o.rule === RULE && o.seq > 0 && o.mission === 'm' && o.model === 'x'), 'provenance: event, mission, model, rule')
  // The same rows, read as excluded: nothing hidden.
  assert.deepEqual(observations(s.engine.db, { counted: false }).map(o => o.task), ['t1', 't2', 't5', 't6', 't7', 't8', 't12', 't13', 't14', 't15', 't16', 't17', 't18'])
  assert.deepEqual(observations(s.engine.db, { counted: true }).map(o => o.task), ['t3', 't4', 't9', 't10', 't11', 't19'])
})

test('an estimate of competence is made of the admissible observations only', () => {
  const s = cases()
  const db = s.engine.db
  // Counted: successes t3, t10, t11; failures t4 (argued review), t9 (established check), t19 (argued refusal). So s = 3, n = 6.
  assert.equal(level(db, agent, 'hydrology'), (4 * 0.8 + 3) / (4 + 6))
  assert.equal(competence(db, { agent: 'a', model: 'x', domain: 'hydrology' }), (2 + 3) / (4 + 6))
  // The same agent with the same history but only the excluded ones would not move from its declared level.
  const only = world()
  only.verdict('t1', 'a', 'self', 'fail')
  only.verdict('t2', 'engine', 'test', 'fail', [failed('environment')])
  only.verdict('t3', 'engine', 'test', 'fail', [failed('permission')])
  only.verdict('t4', 'engine', 'test', 'fail')
  assert.equal(level(only.s.engine.db, agent, 'hydrology'), 0.8, 'four failures that are not the model\'s leave its estimate where it was declared')
  // A failure of the product does lower it.
  only.verdict('t5', 'engine', 'test', 'fail', [failed('product')])
  assert.ok(level(only.s.engine.db, agent, 'hydrology') < 0.8)
  // The routing policy reads the same admissible set (issue #16): of the five failures of model x above, only the last one counts. The adaptive policy therefore weighs ONE observation
  // (prior of weight 4 on 0.5, so 2 / 5), not the five that a rate over every observation of the model (what measures.observed() calls raw) would have used (2 / 9).
  const resource = id => ({ id, model: id, provider: 'p', access: 'local', adapter: 'scripted', capabilities: [], contextWindow: 100000, maxParallel: 2, quality: 0.5 })
  const qualityOf = id => decide(only.s.engine.db, Object.create(only.s.engine.view('m'), { params: { value: { routing: { policy: 'adaptive' }, resources: [resource('x'), resource('y')] } } }), { task: 't6', agent: 'a', estimate: 100 }).candidates.find(c => c.resource === id).terms.quality
  const rows = only.s.engine.db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(counted), 0) AS counted FROM observations WHERE model = 'x' AND domain = 'hydrology'").get()
  assert.deepEqual([Number(rows.n), Number(rows.counted)], [5, 1], 'five observations exist, one counts')
  assert.equal(qualityOf('x'), (4 * 0.5 + 0) / (4 + 1), 'the routing quality of x is made of the one admissible observation')
  assert.notEqual(qualityOf('x'), (4 * 0.5 + 0) / (4 + 5), 'it is not made of every observation')
  assert.equal(qualityOf('y'), 0.5, 'a resource without observation stays at its prior')
})

test('the observations that do not count stay consultable in the directory of the team, by reason', () => {
  const s = cases()
  const row = directory(s.engine.db, { agents: [{ id: 'a', role: 'member', profile: { competencies: { hydrology: 0.8 } } }], tasks: [] }).find(d => d.agent === 'a')
  assert.deepEqual(row.observed.hydrology, { n: 6, successes: 3 })
  assert.deepEqual(row.excluded, { [REASONS.self]: 2, [REASONS.environment]: 2, [REASONS.permission]: 1, [REASONS.interrupted]: 1, [REASONS.unknown]: 6, [REASONS.uncertain]: 1 })
})

test('an interrupted or failed activation says nothing of competence: no observation is made of it', () => {
  const s = setup({ mode: 'hive', agents: ['a'], tasks: [{ domain: 'hydrology' }] })
  const token = s.lease('t1', 'a')
  s.start('act-1', 'a', 't1')
  s.finish('act-1', 'error')
  s.lease('t1', 'a')
  s.start('act-2', 'a', 't1')
  s.finish('act-2', 'timeout')
  assert.equal(token > 0, true)
  assert.deepEqual(observations(s.engine.db), [])
})

test('the same revision of the same task counts once: a second result for it is kept, not counted', () => {
  const s = setup({ mode: 'hive', agents: ['a'], tasks: [{ domain: 'hydrology' }] })
  const w = cases()
  const model = w.engine.events().find(e => e.type === 'competency.observed')
  const event = (seq, ok, method) => ({ ...model, seq, id: `twin-${seq}`, idempotencyKey: `twin-${seq}`, payload: { ...model.payload, agent: 'a', task: 'tw', revision: 1, ok, method, proof: proofOf(method), origin: ok ? null : 'product', certainty: ok ? null : 'judged' } })
  const db = openDb(':memory:')
  apply(db, event(9001, true, 'independent_review'))
  apply(db, event(9002, true, 'user'))
  apply(db, event(9003, false, 'independent_review'))
  const rows = observations(db)
  assert.deepEqual(rows.map(o => [o.seq, o.counted, o.excluded]), [[9001, true, null], [9002, false, REASONS.twin], [9003, false, REASONS.twin]])
  assert.equal(level(db, { id: 'a', profile: {} }, 'hydrology'), 1 / 5, 'one success counted, once')
})

test('the origin of a refusal: recorded always, attributed to the product only with grounds', () => {
  assert.deepEqual(judgedOrigin({}), { origin: 'unknown', certainty: 'uncertain' })
  assert.deepEqual(judgedOrigin({ origin: 'guess', rationale: 'a long enough rationale' }), { origin: 'unknown', certainty: 'uncertain' }, 'an origin that is not one is not believed')
  assert.deepEqual(judgedOrigin({ origin: 'product', rationale: 'the unit is wrong in the model' }), { origin: 'product', certainty: 'judged' })
  assert.deepEqual(judgedOrigin({ origin: 'product', rationale: 'bad' }), { origin: 'product', certainty: 'uncertain' })
  assert.deepEqual(judgedOrigin({ origin: 'product' }), { origin: 'product', certainty: 'uncertain' })
  assert.deepEqual(judgedOrigin({ origin: 'permission', rationale: 'x' }), { origin: 'permission', certainty: 'judged' })
  assert.deepEqual(judgedOrigin({ origin: 'product', rationale: 'a well argued defect', established: { origin: 'timeout', certainty: 'established' } }), { origin: 'unknown', certainty: 'uncertain' })
  assert.deepEqual(judgedOrigin({ origin: 'product', rationale: 'a well argued defect', established: { origin: 'product', certainty: 'established' } }), { origin: 'product', certainty: 'judged' })
  assert.deepEqual(originOfChecks([{ origin: 'environment', certainty: 'established' }, { origin: 'environment', certainty: 'established' }]), { origin: 'environment', certainty: 'established' })
  assert.deepEqual(originOfChecks([{ origin: 'environment', certainty: 'established' }, { origin: 'product', certainty: 'established' }]), { origin: 'unknown', certainty: 'uncertain' })
  assert.deepEqual(originOfChecks([{ origin: 'product', certainty: 'uncertain' }]), { origin: 'unknown', certainty: 'uncertain' })
})

test('the activation of an observation is the verification the engine validated, not a reference the caller gave', () => {
  const w = world()
  w.s.deliver('t1', 'a', 'act-t1')
  const revision = w.s.view().task('t1').revision
  const [type, who, command] = w.s.verdict('t1', 'b', 'independent_review', 'pass')
  w.s.no(/no finished verification|did not run/, type, who, { ...command, execution: 'made-up' })
  w.s.ok(type, who, command)
  const row = observations(w.s.engine.db)[0]
  assert.equal(row.activation, command.execution)
  assert.ok(w.s.view().activation(row.activation) && revision === 1)
  // The person runs no verification: nothing to point to.
  w.s.deliver('t2', 'a', 'act-t2')
  w.s.ok(...w.s.verdict('t2', 'user', 'user', 'pass'))
  assert.equal(observations(w.s.engine.db, { agent: 'a' }).find(o => o.task === 't2').activation, null)
})

/** The journal as an older version wrote it: nothing of what 0.5.0 adds to the observations and to the verdicts. */
const asBefore = events => events.map(e => e.type === 'competency.observed' ? { ...e, payload: Object.fromEntries(Object.entries(e.payload).filter(([k]) => !['proof', 'origin', 'certainty', 'activation'].includes(k))) } : e)

test('an older journal: the diagnoses it already holds are used, those seen before the observation only; what it does not say stays unknown', () => {
  const s = cases()
  const old = observations(replay(asBefore(s.engine.events())))
  const by = Object.fromEntries(old.map(o => [o.task, o]))
  const expect = {
    t1: REASONS.self, t2: REASONS.self, t3: null, t4: REASONS.unknown, t5: REASONS.environment, t6: REASONS.permission, t7: REASONS.interrupted, t8: REASONS.unknown, t9: null, t10: null, t11: null,
    t12: REASONS.unknown, t13: REASONS.unknown, t14: REASONS.unknown, t15: REASONS.unknown, t16: REASONS.unknown, t17: REASONS.unknown, t18: REASONS.unknown, t19: REASONS.unknown,
  }
  for (const [task, reason] of Object.entries(expect)) assert.equal(by[task].excluded, reason, task)
  assert.deepEqual([by.t9.origin, by.t9.certainty], ['product', 'established'], 'a diagnosis already in the journal is used when it is tied to the task and the revision')
  assert.deepEqual([by.t5.origin, by.t5.certainty], ['environment', 'established'])
  assert.deepEqual([by.t4.origin, by.t4.certainty], ['unknown', 'uncertain'], 'a refusal by a reviewer says nothing of its cause unless it said it')
  // A diagnosis that comes AFTER the observation is not evidence at the time of it.
  const events = asBefore(s.engine.events())
  const at = events.findIndex(e => e.type === 'competency.observed' && e.payload.task === 't9')
  const check = events.findIndex(e => e.type === 'check.recorded' && e.payload.task === 't9')
  assert.ok(check < at, 'the check precedes the verdict in the live journal')
  const moved = [...events]; const [c] = moved.splice(check, 1); moved.splice(at, 0, c) // the check now comes after the observation
  assert.equal(observations(replay(moved)).find(o => o.task === 't9').excluded, REASONS.unknown, 'seen too late, it is not used')
  // And the journal as written replays to exactly the rows of the live database.
  assert.deepEqual(dump(replay(s.engine.events())), dump(s.engine.db))
})

test('migration 6 → 7 keeps every row, adds the provenance, applies the rule in order and does nothing the second time', () => {
  const dir = mkdtempSync(join(tmpdir(), 'obs-'))
  const file = join(dir, 'core.sqlite')
  const db = openDb(file)
  for (const c of ['proof', 'origin', 'certainty', 'activation', 'counted', 'excluded', 'rule']) db.exec(`ALTER TABLE observations DROP COLUMN ${c}`)
  const put = (seq, agent, ok, method, task, revision) => db.prepare('INSERT INTO observations VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(seq, 'm', agent, 'x', 'hydrology', 1, ok, null, method, task, revision)
  put(1, 'a', 1, 'self', 't1', 1)
  put(2, 'a', 0, 'self', 't2', 1)
  put(3, 'a', 1, 'independent_review', 't3', 1)
  put(4, 'a', 0, 'independent_review', 't4', 1) // a refusal whose cause the journal does not give: unknown, not the product's
  put(5, 'a', 0, 'test', 't5', 1) // a failed check of which nothing was kept: its origin is unknown
  put(6, 'a', 1, 'test', 't6', 1)
  put(7, 'a', 1, 'user', 't3', 1) // a second result for the same revision of t3
  db.exec('PRAGMA user_version = 6')
  db.close()
  const done = migrate(file, { backups: join(dir, 'backups') })
  assert.deepEqual([done.from, done.to, done.migrated], [6, SCHEMA_VERSION, true])
  assert.ok(existsSync(String(done.backup)), 'a consistent copy was taken first')
  assert.equal(new DatabaseSync(String(done.backup)).prepare('PRAGMA user_version').get()?.user_version, 6)
  const after = new DatabaseSync(file)
  assert.equal(after.prepare('SELECT COUNT(*) AS n FROM observations').get()?.n, 7, 'no row is lost')
  const rows = after.prepare('SELECT seq, proof, origin, counted, excluded, rule FROM observations ORDER BY seq').all().map(r => ({ ...r }))
  assert.deepEqual(rows.map(r => [r.seq, !!r.counted, r.excluded]), [
    [1, false, REASONS.self], [2, false, REASONS.self], [3, true, null], [4, false, REASONS.unknown], [5, false, REASONS.unknown], [6, true, null], [7, false, REASONS.twin]])
  assert.deepEqual(rows.map(r => r.proof), ['self', 'self', 'independent-review', 'independent-review', 'engine-check', 'engine-check', 'user'])
  assert.ok(rows.every(r => r.rule === RULE))
  after.close()
  assert.equal(migrate(file, { backups: join(dir, 'backups') }).migrated, false)
})

test('migrating an older database and rebuilding the same journal give the same observations', () => {
  const s = cases()
  const journal = asBefore(s.engine.events())
  const dir = mkdtempSync(join(tmpdir(), 'obs-eq-'))
  const file = join(dir, 'core.sqlite')
  const built = replay(journal, file)
  // The database an older version would have left: the same events and projections, the observations without what 0.5.0 adds.
  for (const c of ['proof', 'origin', 'certainty', 'activation', 'counted', 'excluded', 'rule']) built.exec(`ALTER TABLE observations DROP COLUMN ${c}`)
  built.exec('PRAGMA user_version = 6')
  built.close()
  const expected = observations(replay(journal))
  const done = migrate(file, { backups: join(dir, 'backups') })
  assert.equal(done.migrated, true)
  const migrated = new DatabaseSync(file)
  const view = db => observations(db).map(o => JSON.stringify(o))
  assert.deepEqual(view(migrated), expected.map(o => JSON.stringify(o)), 'same rows, same proof, origin, certainty, decision and reason')
  assert.ok(expected.some(o => o.origin === 'environment') && expected.some(o => o.counted && !o.ok), 'the journal had usable diagnoses')
  migrated.close()
})

test('the admissible rate of the measures (#16) replays the same rule as the projection: the same verdict for every observation, live or from an older journal', () => {
  const s = cases()
  for (const [what, events] of [['live journal', s.engine.events()], ['older journal', asBefore(s.engine.events())]]) {
    const rows = new Map(observations(replay(events)).map(o => [o.seq, o.counted]))
    const verdicts = admissibleVerdicts(events)
    const observed = events.filter(e => e.type === 'competency.observed')
    assert.ok(observed.length > 10 && observed.some(e => verdicts.get(e)) && observed.some(e => !verdicts.get(e)), `${what}: both admitted and excluded observations are exercised`)
    for (const e of observed) assert.equal(verdicts.get(e), rows.get(e.seq), `${what}: seq ${e.seq} (${e.payload.task})`)
  }
})
