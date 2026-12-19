// What a verdict teaches about the competence of an agent with a model (TEAM p.7: "succès vérifiés" and "échecs vérifiés", the failed evaluations
// kept as traces). Seven things are kept apart and none stands for another:
//   outcome       the task passed or failed                       (`ok`)
//   quality       the quality of the deliverable, when one is given (`quality`)
//   proof         what showed it: a check run by the engine, an independent review, the person, or the author's own word (`proof`)
//   origin        for a failure, where it comes from: the product, the environment, a permission, an interruption, or unknown (`origin`, `certainty`)
//   competence    an ESTIMATE, computed from the admissible observations only (`counted`), never stored as a fact
//   efficiency    what the intervention cost: in the measures of the journal, tied to the verification by `activation`
//   organisation  the quality of the decisions of the organisation: not an observation of the model, never mixed in here
// An observation that is not admissible is KEPT, with its provenance and the reason it does not count: nothing is deleted, nothing is hidden.
// The rule is pure and versioned: the journal holds facts, the rule says what counts, and a replay applies the rule again.
import { need } from './validate.mjs'

export const RULE = 1

/** The proof each method of verdict stands for. */
export const PROOF = { test: 'engine-check', independent_review: 'independent-review', user: 'user', self: 'self' }
export const proofOf = method => PROOF[method] ?? 'unknown'

export const REASONS = {
  self: 'self-evaluation: the author\'s own word is not an independent proof',
  unverified: 'unverified: no recognised proof stands behind this verdict',
  environment: 'the failure comes from the environment, not from the model',
  permission: 'the failure comes from a missing permission, not from the model',
  interrupted: 'the work was interrupted or timed out, which says nothing of the model',
  unknown: 'the origin of the failure is not established (it stays unknown)',
  twin: 'a result of this revision of this task is already counted',
}

/** What the facts of an observation say about its origin, when the journal did not record one (journals written before 0.5.0). */
export function defaultOrigin({ ok, method }) {
  if (ok || method === 'self') return { origin: null, certainty: null }
  // A refusal by another agent or by the person is a judgement of the deliverable. A failed check with no diagnosis is of unknown origin: it stays unknown.
  if (method === 'independent_review' || method === 'user') return { origin: 'product', certainty: 'judged' }
  return { origin: 'unknown', certainty: 'uncertain' }
}

/**
 * Does this observation count in an estimate of competence, and if not, why not.
 * @param {{ok: boolean|number, proof: string, origin?: string|null}} facts @param {{twin?: boolean}} [context]
 * @returns {{counted: boolean, reason: string|null}}
 */
export function admissibility({ ok, proof, origin }, { twin = false } = {}) {
  if (proof === 'self') return { counted: false, reason: REASONS.self }
  if (!['engine-check', 'independent-review', 'user'].includes(proof)) return { counted: false, reason: REASONS.unverified }
  if (!ok) {
    if (origin === 'environment') return { counted: false, reason: REASONS.environment }
    if (origin === 'permission') return { counted: false, reason: REASONS.permission }
    if (origin === 'timeout') return { counted: false, reason: REASONS.interrupted }
    if (origin !== 'product') return { counted: false, reason: REASONS.unknown }
  }
  if (twin) return { counted: false, reason: REASONS.twin }
  return { counted: true, reason: null }
}

/** The facts of a `competency.observed` event, with what an older event did not record filled in by the rule above, and the verdict on them. */
export function judge(db, event) {
  const p = event.payload ?? event
  const proof = p.proof ?? proofOf(p.method)
  const found = p.origin === undefined ? defaultOrigin({ ok: !!p.ok, method: p.method }) : { origin: p.origin, certainty: p.certainty ?? null }
  const twin = !!db.prepare('SELECT 1 FROM observations WHERE mission = ? AND agent = ? AND task = ? AND revision = ? AND counted = 1').get(event.mission, p.agent, p.task, p.revision)
  return { proof, ...found, ...admissibility({ ok: !!p.ok, proof, origin: found.origin }, { twin }) }
}

/** Every observation, with its provenance, the counted and the others alike. @param {{agent?: string, model?: string, domain?: string, counted?: boolean}} [where] */
export function observations(db, where = {}) {
  const clauses = Object.entries({ agent: where.agent, model: where.model, domain: where.domain }).filter(([, v]) => v !== undefined)
  const sql = `SELECT * FROM observations${clauses.length || where.counted !== undefined ? ' WHERE ' : ''}${[...clauses.map(([k]) => `${k} = ?`), ...where.counted === undefined ? [] : [`counted = ${where.counted ? 1 : 0}`]].join(' AND ')} ORDER BY seq`
  return db.prepare(sql).all(...clauses.map(([, v]) => v)).map(r => ({
    seq: Number(r.seq), mission: String(r.mission), agent: String(r.agent), model: String(r.model), domain: String(r.domain), difficulty: Number(r.difficulty), ok: !!r.ok,
    quality: r.quality === null ? null : Number(r.quality), method: String(r.method), proof: String(r.proof), origin: r.origin === null ? null : String(r.origin),
    certainty: r.certainty === null ? null : String(r.certainty), task: String(r.task), revision: Number(r.revision), activation: r.activation === null ? null : String(r.activation),
    counted: !!r.counted, excluded: r.excluded === null ? null : String(r.excluded), rule: Number(r.rule),
  }))
}

/** The same rule, applied to the rows of a database made before it existed (migration 6 → 7), in the order they were written. */
export function backfill(db) {
  need(db, 'backfill: a database')
  const rows = db.prepare('SELECT seq, mission, agent, task, revision, ok, method FROM observations ORDER BY seq').all()
  const update = db.prepare('UPDATE observations SET proof = ?, origin = ?, certainty = ?, counted = ?, excluded = ?, rule = ? WHERE seq = ?')
  // Every row starts as not counted: a later row must not be taken for the twin of an earlier one it has not yet been judged against.
  db.exec('UPDATE observations SET counted = 0')
  for (const r of rows) {
    const verdict = judge(db, { mission: r.mission, payload: { agent: r.agent, task: r.task, revision: r.revision, ok: !!r.ok, method: r.method } })
    update.run(verdict.proof, verdict.origin, verdict.certainty, verdict.counted ? 1 : 0, verdict.reason, RULE, r.seq)
  }
  return rows.length
}
