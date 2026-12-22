// ADAPTIVE observation mode: what a mechanism WOULD do, written down without doing it.
//
// Each adaptive mechanism has one of three states, set per mission (`params.adaptive = { <mechanism>: 'off' | 'observe' | 'on' }`); `off` is the default and what a mission without the parameter has.
//  - off:     the mechanism is not consulted. Nothing is journaled.
//  - observe: the mechanism formulates a recommendation, which is journaled (`recommendation.recorded`) and applied by nothing. It is never read back by any decision.
//  - on:      the mechanism may apply its recommendation. A mechanism that is not implemented can not be put there: the mission is refused rather than declared active.
// Three things stay apart: the recommendation (`recommendation.recorded`), the decision the existing mechanism really applied (`efficiency.decision`, unchanged), and the result later
// observed (`recommendation.outcome`). A gain is never stated as saved: a recommendation carries at most a theoretical estimate, marked as such, and the outcome says `unmeasured`.
// The same code serves the four organisations (the engine calls it, whatever the mode) and no provider or execution modality is named in it.
import { need } from './validate.mjs'

export const ADAPTIVE_MODES = ['off', 'observe', 'on']
export const DEFAULT_MODE = 'off'

/** The planned mechanisms. `implemented` is true only when the mechanism really exists and may be turned on; none does yet (later issues of the phase). */
export const MECHANISMS = {
  routing: { implemented: false, about: 'which resource to use for an activation' },
  context: { implemented: true, about: 'the order of the blocks of the context of a call (issue #28); what to select is the mechanism `selection`' },
  selection: { implemented: true, about: 'what the code of the call shows, by the information need of the action (issue #29); independent of the order of the blocks' },
  differential: { implemented: true, about: 'the files a conversation already holds are named, not repeated (issue #30); a repair only, and only on a conversation confirmed to be kept' },
  estimation: { implemented: false, about: 'the cost an activation is expected to have' },
  verification: { implemented: false, about: 'which check to run, and how far' },
}

/** @type {Map<string, {on: string[], recommend: (ctx: any) => any}>} what can recommend, by mechanism. Empty in production until a mechanism is implemented. */
const recommenders = new Map()
/** Registers the recommender of a mechanism (one per mechanism). @param {string} mechanism @param {{on: string[], recommend: (ctx: any) => any}} recommender */
export function registerRecommender(mechanism, recommender) {
  need(mechanism in MECHANISMS, `adaptive: unknown mechanism: ${mechanism}`)
  need(!recommenders.has(mechanism), `adaptive: ${mechanism} already has a recommender`)
  recommenders.set(mechanism, recommender)
  return () => { recommenders.delete(mechanism) }
}

/** The modes of a mission: every mechanism, `off` unless it was set. @param {any} params */
export function adaptiveModes(params) {
  const set = params?.adaptive ?? {}
  return Object.fromEntries(Object.keys(MECHANISMS).map(m => [m, set[m] ?? DEFAULT_MODE]))
}

/** Validates what a mission asks: known mechanisms, known modes, and nothing `on` that is not implemented. @param {any} adaptive */
export function checkAdaptive(adaptive) {
  if (adaptive === undefined) return
  need(adaptive && typeof adaptive === 'object' && !Array.isArray(adaptive), 'adaptive: an object, one mode per mechanism')
  for (const [m, mode] of Object.entries(adaptive)) {
    need(m in MECHANISMS, `adaptive: unknown mechanism: ${m}`)
    need(ADAPTIVE_MODES.includes(mode), `adaptive.${m}: one of ${ADAPTIVE_MODES.join(', ')}`)
    need(mode !== 'on' || MECHANISMS[/** @type {keyof typeof MECHANISMS} */ (m)].implemented, `adaptive.${m}: not implemented, it can not be on`)
  }
}

/** A copy made of data only (the view carries functions): what a recommender changes, it changes in the copy. */
const plain = value => JSON.parse(JSON.stringify(value ?? null))

/**
 * What a recommender may read: a database it can only query. Three layers, none of them a convention: the statement must be a SELECT; the connection is put in `query_only` for the
 * time of the call, so SQLite itself refuses any write; and the function is revoked when the call ends, so a copy kept by the recommender reads nothing afterwards.
 * @param {any} db
 */
function readOnly(db) {
  let live = true
  return { revoke: () => { live = false }, query: (/** @type {string} */ sql, /** @type {any[]} */ ...args) => {
    need(live, 'adaptive: a recommender only reads while it is called')
    need(/^\s*select\b/i.test(sql) && !/;\s*\S/.test(sql), 'adaptive: a recommender only reads, one statement')
    return db.prepare(sql).all(...args)
  } }
}

/** Runs a recommender with the connection read-only, whatever happens, and puts it back as it was. @param {any} db @param {() => any} call */
function guarded(db, call) {
  const was = Number(db.prepare('PRAGMA query_only').get()?.query_only ?? 0)
  db.exec('PRAGMA query_only = 1')
  try { return call() } finally { db.exec(`PRAGMA query_only = ${was}`) }
}

/**
 * The admissible proofs among the operations of a journal: the checks that passed AND can stand as proof (not trivial). What a recommender learns from. The raw count of passes
 * (`findings.passed`) says only that a command ended well; it is never a reason to recommend anything.
 * @param {{type: string, payload: any}[]} events
 */
export function admissibleProofs(events) {
  return events.filter(e => e.type === 'operation.result' && e.payload.result?.admissible === true).map(e => e.payload)
}

/**
 * The recommendations of the mechanisms that observe, for the events a command produced. Called by the engine after the command is decided; reads only; never throws.
 * @param {{state: any, db: any, produced: {type: string, payload: any, version?: number}[], key: string}} command
 */
export function observe({ state, db, produced, key }) {
  const modes = adaptiveModes(state?.params)
  const out = []
  produced.forEach((p, i) => {
    for (const [mechanism, recommender] of recommenders) {
      if (modes[mechanism] !== 'observe' || !recommender.on.includes(p.type)) continue
      const id = `${mechanism}:${key}#${i}`
      let said
      const reader = readOnly(db)
      try {
        said = guarded(db, () => recommender.recommend({ event: plain(p), state: plain(state), query: reader.query }))
        // What comes back is data, copied: no reference to anything of the recommender or of the engine stays in the journal, and an answer that is not there yet (a promise) is no answer.
        if (said && typeof said.then === 'function') said = { unavailable: 'the recommender is asynchronous: only an answer given at once is recorded' }
        else said = plain(said)
      } catch (error) { said = { unavailable: `the recommender failed: ${String(/** @type {any} */ (error)?.message ?? error)}` } } finally { reader.revoke() }
      if (!said || typeof said !== 'object') continue
      out.push({ type: 'recommendation.recorded', version: 1, payload: {
        format: 1, recommendation: id, mechanism, mode: 'observe', applied: false, source: { event: p.type, key: `${key}#${i}` }, subject: said.subject ?? null,
        recommended: said.recommended ?? null, basis: said.basis ?? null,
        // At most a theoretical estimate; never a saving.
        estimate: said.estimate === undefined || said.estimate === null ? null : { kind: 'theoretical', value: said.estimate }, unavailable: said.unavailable ?? null } })
    }
  })
  return out
}

/** The recommendations still without a result for a task. @param {any} db @param {string} mission @param {string} task */
function pending(db, mission, task) {
  const rows = db.prepare("SELECT type, payload FROM events WHERE mission = ? AND type IN ('recommendation.recorded', 'recommendation.outcome') ORDER BY seq").all(mission)
  const closed = new Set()
  const open = []
  for (const r of rows) { const p = JSON.parse(String(r.payload)); if (r.type === 'recommendation.outcome') closed.add(p.recommendation); else if (p.subject?.task === task) open.push(p) }
  return open.filter(p => !closed.has(p.recommendation))
}

/**
 * The result observed for a recommendation, when the task it concerned is accepted or refused. It states what happened, not what would have: no gain is measured, since the
 * recommendation was not applied and the other path was not taken.
 * @param {{state: any, db: any, produced: {type: string, payload: any}[], mission: string}} command
 */
export function outcomes({ state, db, produced, mission }) {
  if (!state || !Object.values(adaptiveModes(state.params)).includes('observe')) return []
  return produced.filter(p => p.type === 'task.accepted' || p.type === 'task.refused').flatMap(p => pending(db, mission, p.payload.task).map(r => ({
    type: 'recommendation.outcome', version: 1, payload: { format: 1, recommendation: r.recommendation, mechanism: r.mechanism, applied: false,
      observed: { task: p.payload.task, verdict: p.type === 'task.accepted' ? 'accepted' : 'refused' }, gain: { kind: 'unmeasured', note: 'the recommendation was not applied: nothing can be said to have been saved' } } })))
}
