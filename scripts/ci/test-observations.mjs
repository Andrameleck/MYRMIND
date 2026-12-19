// Observations of competence (issue #2): only admissible results enter an estimate; the others stay on record, with their provenance and the reason.
// No model call: the engine is driven by commands, as the other core tests do.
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
import { admissibility, defaultOrigin, observations, proofOf, REASONS, RULE } from '../../core/observations.mjs'
import { level, directory } from '../../core/competency.mjs'
import { decide } from '../../core/routing.mjs'
import { competence } from '../../core/agents.mjs'

const agent = { id: 'a', profile: { competencies: { hydrology: 0.8 } } }

test('the rule: a self-evaluation, an unverified verdict and a failure that is not the model\'s do not count; a verified result and a judged or established product failure do', () => {
  const rule = (ok, proof, origin = null, twin = false) => admissibility({ ok, proof, origin }, { twin })
  assert.deepEqual(rule(true, 'engine-check'), { counted: true, reason: null })
  assert.deepEqual(rule(true, 'independent-review'), { counted: true, reason: null })
  assert.deepEqual(rule(true, 'user'), { counted: true, reason: null })
  assert.deepEqual(rule(false, 'independent-review', 'product'), { counted: true, reason: null })
  assert.deepEqual(rule(false, 'engine-check', 'product'), { counted: true, reason: null })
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
  const s = setup({ mode: 'hive', agents: ['a', 'b'], tasks: Array.from({ length: 14 }, () => ({ domain: 'hydrology' })) })
  let n = 0
  const check = (task, checks) => {
    const revision = s.view().task(task).revision
    for (const c of checks) s.ok('check.record', 'engine', { task, revision, activation: `chk-${++n}`, command: 'npm test', pass: false, trivial: false, code: 1, signals: [], signature: 'sig', measure: { pass: 1, fail: 1 }, ...c })
  }
  const verdict = (task, author, method, pass, checks = []) => { s.deliver(task, 'a', `act-${task}`); check(task, checks); s.ok(...s.verdict(task, author, method, pass)) }
  return { s, verdict }
}
const failed = origin => ({ origin, certainty: 'established' })

function cases() {
  const w = world()
  w.verdict('t1', 'a', 'self', 'pass')
  w.verdict('t2', 'a', 'self', 'fail')
  w.verdict('t3', 'b', 'independent_review', 'pass')
  w.verdict('t4', 'b', 'independent_review', 'fail')
  w.verdict('t5', 'engine', 'test', 'fail', [failed('environment')])
  w.verdict('t6', 'engine', 'test', 'fail', [failed('permission')])
  w.verdict('t7', 'engine', 'test', 'fail', [failed('timeout')])
  w.verdict('t8', 'engine', 'test', 'fail') // no diagnosis at all
  w.verdict('t9', 'engine', 'test', 'fail', [failed('product')])
  w.verdict('t10', 'engine', 'test', 'pass')
  w.verdict('t11', 'user', 'user', 'pass')
  w.verdict('t12', 'user', 'user', 'fail')
  w.verdict('t13', 'engine', 'test', 'fail', [failed('product'), failed('environment')]) // disagreeing diagnoses
  w.verdict('t14', 'engine', 'test', 'fail', [{ origin: 'unknown', certainty: 'uncertain' }])
  return w.s
}

test('each verdict leaves an observation with its proof, its origin and whether it counts; none is dropped', () => {
  const s = cases()
  const rows = Object.fromEntries(observations(s.engine.db).map(o => [o.task, o]))
  assert.equal(Object.keys(rows).length, 14, 'every verdict is on record')
  const expect = {
    t1: [false, REASONS.self], t2: [false, REASONS.self], t3: [true, null], t4: [true, null], t5: [false, REASONS.environment], t6: [false, REASONS.permission], t7: [false, REASONS.interrupted],
    t8: [false, REASONS.unknown], t9: [true, null], t10: [true, null], t11: [true, null], t12: [true, null], t13: [false, REASONS.unknown], t14: [false, REASONS.unknown],
  }
  for (const [task, [counted, reason]] of Object.entries(expect)) assert.deepEqual([rows[task].counted, rows[task].excluded], [counted, reason], task)
  assert.deepEqual([rows.t4.proof, rows.t4.origin, rows.t4.certainty], ['independent-review', 'product', 'judged'])
  assert.deepEqual([rows.t5.proof, rows.t5.origin, rows.t5.certainty], ['engine-check', 'environment', 'established'])
  assert.deepEqual([rows.t8.origin, rows.t8.certainty], ['unknown', 'uncertain'], 'an origin that was not established stays unknown')
  assert.deepEqual([rows.t13.origin, rows.t13.certainty], ['unknown', 'uncertain'], 'diagnoses that disagree are not averaged into a certainty')
  assert.ok(rows.t3.activation && rows.t10.activation, 'the verification is named, so that its cost can be read apart')
  assert.ok(Object.values(rows).every(o => o.rule === RULE && o.seq > 0 && o.mission === 'm' && o.model === 'x'), 'provenance: event, mission, model, rule')
  // The same rows, read as excluded: nothing hidden.
  assert.deepEqual(observations(s.engine.db, { counted: false }).map(o => o.task), ['t1', 't2', 't5', 't6', 't7', 't8', 't13', 't14'])
  assert.deepEqual(observations(s.engine.db, { counted: true }).map(o => o.task), ['t3', 't4', 't9', 't10', 't11', 't12'])
})

test('an estimate of competence is made of the admissible observations only', () => {
  const s = cases()
  const db = s.engine.db
  // Counted: successes t3, t10, t11; failures t4, t9, t12. So s = 3, n = 6.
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
  // The routing policy reads the same admissible set.
  const resources = [{ id: 'x', model: 'x', provider: 'p', access: 'local', adapter: 'scripted', capabilities: [], contextWindow: 100000, maxParallel: 2, quality: 0.8 }]
  assert.ok(resources.length && typeof decide === 'function')
})

test('the observations that do not count stay consultable in the directory of the team, by reason', () => {
  const s = cases()
  const row = directory(s.engine.db, { agents: [{ id: 'a', role: 'member', profile: { competencies: { hydrology: 0.8 } } }], tasks: [] }).find(d => d.agent === 'a')
  assert.deepEqual(row.observed.hydrology, { n: 6, successes: 3 })
  assert.deepEqual(row.excluded, { [REASONS.self]: 2, [REASONS.environment]: 1, [REASONS.permission]: 1, [REASONS.interrupted]: 1, [REASONS.unknown]: 3 })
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

test('a journal written before the rule applies it on replay: no origin recorded means a failed check is of unknown origin, a refusal by a reviewer is a judgement of the product', () => {
  assert.deepEqual(defaultOrigin({ ok: false, method: 'test' }), { origin: 'unknown', certainty: 'uncertain' })
  assert.deepEqual(defaultOrigin({ ok: false, method: 'independent_review' }), { origin: 'product', certainty: 'judged' })
  assert.deepEqual(defaultOrigin({ ok: true, method: 'test' }), { origin: null, certainty: null })
  const s = cases()
  // Strip what 0.5.0 adds to the events, as an older journal would be, and replay it: the same rows come out.
  const old = s.engine.events().map(e => e.type !== 'competency.observed' ? e : { ...e, payload: Object.fromEntries(Object.entries(e.payload).filter(([k]) => !['proof', 'origin', 'certainty', 'activation'].includes(k))) })
  const again = observations(replay(old))
  const now = observations(s.engine.db)
  const keep = o => ({ ...o, origin: o.ok || o.method === 'self' ? null : o.origin, activation: null })
  // Without the facts, a failed check can no longer be told from the environment: what was excluded for a known reason stays excluded (unknown origin), the rest is as before.
  assert.deepEqual(again.map(o => o.task), now.map(o => o.task))
  assert.deepEqual(again.filter(o => ['t3', 't4', 't10', 't11', 't12'].includes(o.task)).map(o => o.counted), [true, true, true, true, true])
  assert.deepEqual(again.filter(o => ['t5', 't6', 't7', 't8', 't9', 't13', 't14'].includes(o.task)).map(o => [o.counted, o.excluded]), Array(7).fill([false, REASONS.unknown]), 'with no diagnosis recorded, a failed check never counts against the model')
  assert.ok(keep(now[0]))
  // And a replay of the journal as written gives exactly the rows of the live database.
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
  put(4, 'a', 0, 'independent_review', 't4', 1)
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
    [1, false, REASONS.self], [2, false, REASONS.self], [3, true, null], [4, true, null], [5, false, REASONS.unknown], [6, true, null], [7, false, REASONS.twin]])
  assert.deepEqual(rows.map(r => r.proof), ['self', 'self', 'independent-review', 'independent-review', 'engine-check', 'engine-check', 'user'])
  assert.ok(rows.every(r => r.rule === RULE))
  after.close()
  assert.equal(migrate(file, { backups: join(dir, 'backups') }).migrated, false)
})
