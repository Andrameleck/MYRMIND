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
  uncertain: 'the product is blamed, but not established enough to count against the model',
  twin: 'a result of this revision of this task is already counted',
}

export const ORIGINS = ['product', 'environment', 'permission', 'timeout', 'unknown']
const UNKNOWN = { origin: 'unknown', certainty: 'uncertain' }
const NONE = { origin: null, certainty: null }

/** The origin the failed deterministic checks of a revision agree on, when they all agree and each is established; otherwise unknown. @param {{origin?: string|null, certainty?: string|null}[]} failed */
export function originOfChecks(failed) {
  const origins = new Set(failed.map(c => c.origin ?? 'unknown'))
  if (origins.size === 1 && failed.every(c => c.certainty === 'established')) return { origin: [...origins][0], certainty: 'established' }
  return UNKNOWN
}

/**
 * The origin a verdict attributes to a refusal. A refusal is always recorded; whether it is the product's fault is a separate claim, and it is made only
 * with grounds: a reviewer or the person who says `product` AND argues it is judged; without the argument it stays uncertain; without a statement it is unknown.
 * What the engine established by itself (a failed check of the same revision whose origin is the environment, a permission or an interruption) outweighs a claim that blames the product.
 * @param {{origin?: unknown, rationale?: unknown, established?: {origin: string|null, certainty: string|null}|null}} claim
 */
export function judgedOrigin({ origin, rationale, established = null }) {
  if (typeof origin !== 'string' || !ORIGINS.includes(origin) || origin === 'unknown') return UNKNOWN
  if (origin !== 'product') return { origin, certainty: 'judged' }
  if (established && established.certainty === 'established' && established.origin !== 'product' && established.origin !== 'unknown') return UNKNOWN
  return { origin, certainty: typeof rationale === 'string' && rationale.trim().length >= 10 ? 'judged' : 'uncertain' }
}

/** What the journal alone says about the origin of a refusal, for an observation written before 0.5.0 (no origin recorded): only the checks seen BEFORE it, so a replay is the same as a migration. */
export function recordedOrigin(db, { mission, seq, task, revision, ok, method }) {
  if (ok || method === 'self') return NONE
  if (method !== 'test') return UNKNOWN // a refusal by a reviewer or the person says nothing of its cause unless it was stated
  const failed = db.prepare("SELECT payload FROM events WHERE mission = ? AND type = 'check.recorded' AND seq < ? ORDER BY seq").all(mission, seq ?? Number.MAX_SAFE_INTEGER)
    .map(r => JSON.parse(String(r.payload))).filter(c => c.task === task && c.revision === revision && !c.pass && !c.trivial)
  return failed.length ? originOfChecks(failed) : UNKNOWN
}

/**
 * Does this observation count in an estimate of competence, and if not, why not.
 * @param {{ok: boolean|number, proof: string, origin?: string|null, certainty?: string|null}} facts @param {{twin?: boolean}} [context]
 * @returns {{counted: boolean, reason: string|null}}
 */
export function admissibility({ ok, proof, origin, certainty = null }, { twin = false } = {}) {
  if (proof === 'self') return { counted: false, reason: REASONS.self }
  if (!['engine-check', 'independent-review', 'user'].includes(proof)) return { counted: false, reason: REASONS.unverified }
  if (!ok) {
    if (origin === 'environment') return { counted: false, reason: REASONS.environment }
    if (origin === 'permission') return { counted: false, reason: REASONS.permission }
    if (origin === 'timeout') return { counted: false, reason: REASONS.interrupted }
    if (origin !== 'product') return { counted: false, reason: REASONS.unknown }
    if (certainty !== 'established' && certainty !== 'judged') return { counted: false, reason: REASONS.uncertain }
  }
  if (twin) return { counted: false, reason: REASONS.twin }
  return { counted: true, reason: null }
}

/** The facts of a `competency.observed` event, with what an older event did not record filled in by the rule above, and the verdict on them. */
export function judge(db, event) {
  const p = event.payload ?? event
  const proof = p.proof ?? proofOf(p.method)
  const found = p.origin === undefined ? recordedOrigin(db, { mission: event.mission, seq: event.seq, task: p.task, revision: p.revision, ok: !!p.ok, method: p.method }) : { origin: p.origin, certainty: p.certainty ?? null }
  const twin = !!db.prepare('SELECT 1 FROM observations WHERE mission = ? AND agent = ? AND task = ? AND revision = ? AND counted = 1').get(event.mission, p.agent, p.task, p.revision)
  return { proof, ...found, ...admissibility({ ok: !!p.ok, proof, origin: found.origin, certainty: found.certainty }, { twin }) }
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
    const verdict = judge(db, { mission: r.mission, seq: r.seq, payload: { agent: r.agent, task: r.task, revision: r.revision, ok: !!r.ok, method: r.method } })
    update.run(verdict.proof, verdict.origin, verdict.certainty, verdict.counted ? 1 : 0, verdict.reason, RULE, r.seq)
  }
  return rows.length
}
