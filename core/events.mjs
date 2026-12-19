// The formats of the events that ADAPTIVE reads, and the two it adds: `operation.result` and `efficiency.decision`.
//
// A format number is carried by the payload (`format`); an event without one is format 1, which is what every older journal holds. A newer format only ADDS optional fields, so a
// reader of an older one is not broken and an older journal is read by the newer code as it is. Nothing is rewritten. A field a mechanism can not state is `null` with a reason, never invented.
// Every event type has a projection in core/state.mjs (these two have an empty one): an event without one would break the replay.
import { need, text, int } from './validate.mjs'
import { hash } from './util.mjs'

/** The events of ADAPTIVE (§17): their current format, and what each format added to the one before. */
export const EVENT_FORMATS = {
  'routing.decided': { format: 2, added: { 2: ['format', 'organisation', 'policyId', 'unavailable'] } },
  'context.built': { format: 2, added: { 2: ['format', 'chars', 'parts', 'unavailable'] } },
  'competency.observed': { format: 2, added: { 2: ['format', 'evidence'] } },
  'claim.promoted': { format: 2, added: { 2: ['format', 'reason', 'status'] } },
  'operation.result': { format: 1, added: { 1: ['format', 'operation', 'scope', 'outcome', 'result', 'cause', 'reason', 'source', 'resources'] } },
  'efficiency.decision': { format: 1, added: { 1: ['format', 'decision', 'source', 'subject', 'chosen', 'basis', 'alternatives', 'cause', 'organisation', 'decider', 'estimate', 'unavailable'] } },
}

/**
 * The format of the journal a mission follows, decided when the mission is created (`params.journalFormat`). From 2, the engine also journals `operation.result` and
 * `efficiency.decision`. A mission created before, or by a caller that does not ask for it, has format 1 and gets exactly the events it always had: the number of every event
 * after them does not move (a simulation draws on it), and an old journal that is resumed stays what it was. Nothing is rewritten.
 */
export const JOURNAL_FORMAT = 2
export const instrumented = state => Number(state?.params?.journalFormat ?? 1) >= 2

/** The format an event was written in: the one it says, else the first (every event of an older journal). */
export const formatOf = event => Number.isInteger(event?.payload?.format) && event.payload.format > 0 ? event.payload.format : 1

export const OPERATIONS = ['check']
export const OUTCOMES = ['completed', 'failed', 'refused', 'unavailable']
export const SCOPES = ['standalone', 'embedded']
export const ORIGINS = ['product', 'environment', 'unknown']
export const CERTAINTIES = ['established', 'uncertain', 'unknown']

/**
 * What a deterministic operation did, in the journal.
 * `outcome` is about the OPERATION: `completed` it ran to an end (whatever it found: the finding is `result`), `failed` it could not be carried out, `refused` it was not run
 * (a command that holds a secret), `unavailable` it could not be run here. A refusal or an unavailable operation has NO result: none is made up.
 * `cause` tells where a failed finding comes from; what is not established is `unknown`, never guessed. `resources`: what the operation took; it happens inside an activation
 * (`accountedIn`), whose own time already contains it, so it is never added to the time of calls.
 */
export const eventCommands = {
  'operation.record'({ state, payload, author }) {
    need(author === 'engine', 'operation: only the engine records what it ran')
    need(OPERATIONS.includes(payload.operation), `operation: one of ${OPERATIONS.join(', ')}`)
    need(OUTCOMES.includes(payload.outcome), `operation: outcome is one of ${OUTCOMES.join(', ')}`)
    need(SCOPES.includes(payload.scope), `operation: scope is one of ${SCOPES.join(', ')}`)
    const activation = text(payload.activation, 'activation')
    need(state.activation(activation), 'operation: unknown activation')
    const ran = payload.outcome === 'completed'
    need(!ran || typeof payload.result?.pass === 'boolean', 'operation: a completed operation says what it found')
    need(ran || payload.result === undefined || payload.result === null, 'operation: an operation that did not run has no result')
    const failed = ran && payload.result.pass === false
    const origin = failed ? (ORIGINS.includes(payload.cause?.origin) ? payload.cause.origin : 'unknown') : null
    const certainty = failed ? (CERTAINTIES.includes(payload.cause?.certainty) ? payload.cause.certainty : 'unknown') : null
    const reason = ran ? null : text(payload.reason, 'reason').slice(0, 300)
    const ms = Number.isFinite(payload.resources?.durationMs) && payload.resources.durationMs >= 0 ? payload.resources.durationMs : null
    return [{ type: 'operation.result', version: 1, payload: {
      format: 1, operation: payload.operation, scope: payload.scope, outcome: payload.outcome, activation, task: payload.task ?? null, revision: payload.revision ?? null,
      result: ran ? { pass: payload.result.pass, code: Number.isInteger(payload.result.code) ? payload.result.code : null } : null,
      cause: failed ? { origin, certainty, established: certainty === 'established' && origin !== 'unknown', signals: Array.isArray(payload.cause?.signals) ? payload.cause.signals.slice(0, 8).map(String) : [] } : null,
      reason, source: ['author', 'person', 'engine'].includes(payload.source) ? payload.source : null,
      // the command is not repeated here (it is in `check.recorded`, and a command that holds a secret is never kept): only a short fingerprint, when it ran
      commandRef: ran && typeof payload.command === 'string' ? hash(payload.command).slice(0, 12) : null,
      resources: { durationMs: ms, source: ms === null ? null : 'measured', accountedIn: activation, additive: false, tokens: null, tokensReason: 'a deterministic operation uses no model',
        ...(ms === null ? { unavailable: 'the duration was not measured' } : {}) },
    } }]
  },
}

/** The decisions the engine already takes, as one envelope. Only the events of those mechanisms are read; the mechanisms are not touched.
 *  @param {{type: string, payload: any}} e @param {{mode?: string, author?: string, sourceKey?: string | null}} context @returns {any | null} */
export function decisionOf(e, { mode = 'none', author = 'engine', sourceKey = null } = {}) {
  const p = e.payload
  const base = { format: 1, organisation: mode, decider: author, source: { event: e.type, key: sourceKey }, mechanism: 'existing', alternatives: null, cause: null, estimate: null }
  const none = (...what) => ({ unavailable: Object.fromEntries(what.map(w => [w, 'the mechanism does not state it'])) })
  switch (e.type) {
    case 'routing.decided': return { ...base, decision: 'routing', subject: { activation: p.activation ?? null, task: p.descriptor?.task ?? null },
      chosen: p.resource ?? null, basis: p.reason ?? null, alternatives: Array.isArray(p.candidates) ? p.candidates.length : null, rejected: Array.isArray(p.rejected) ? p.rejected.length : null,
      estimate: Array.isArray(p.candidates) && p.candidates[0] && Number.isFinite(p.candidates[0].utility) ? { utility: p.candidates[0].utility } : null, policy: p.policy ?? null, ...none('expectedGain') }
    case 'loop.decided': return { ...base, decision: 'loop', subject: { task: p.task, revision: p.revision }, chosen: p.action, basis: p.reason ?? null, alternatives: 3,
      cause: p.action === 'accept' ? null : { origin: ORIGINS.includes(p.origin) ? p.origin : 'unknown', certainty: CERTAINTIES.includes(p.diagnosisCertainty) ? p.diagnosisCertainty : 'unknown' }, ...none('expectedGain') }
    case 'plan.noted': return { ...base, decision: `plan:${p.kind}`, subject: { task: p.task ?? null }, chosen: p.kind, basis: p.reason ?? null, ...none('alternatives', 'expectedGain') }
    case 'decision.recorded': return { ...base, decision: 'team', subject: { task: p.task ?? null, decision: p.decision }, chosen: p.selected ?? null, basis: Array.isArray(p.criteria) ? p.criteria.join('; ') : null,
      alternatives: Array.isArray(p.options) ? p.options.length : null, ...none('expectedGain') }
    case 'population.evaluated': return { ...base, decision: 'population', subject: { epoch: p.epoch }, chosen: { target: p.target, above: p.above, below: p.below }, basis: null, ...none('basis', 'alternatives', 'expectedGain') }
    case 'intent.chosen': return { ...base, decision: 'intent', subject: { agent: p.agent }, chosen: p.key ?? null, basis: null, ...none('basis', 'alternatives', 'expectedGain') }
    default: return null
  }
}

export const DECISION_SOURCES = ['routing.decided', 'loop.decided', 'plan.noted', 'decision.recorded', 'population.evaluated', 'intent.chosen']

/**
 * The decisions of a journal, in a common form, whatever its age: those recorded as `efficiency.decision`, and, for a journal from before them, the ones read back from the events
 * of the mechanisms (marked `derived`). Nothing is counted twice: a source that has a recorded decision is not derived again.
 * @param {{type: string, payload: any, mode?: string, author?: string, idempotencyKey?: string}[]} events
 */
export function efficiencyDecisions(events) {
  const recorded = events.filter(e => e.type === 'efficiency.decision')
  const have = new Set(recorded.map(e => e.payload.source?.key).filter(Boolean))
  const derived = events.filter(e => DECISION_SOURCES.includes(e.type) && !have.has(e.idempotencyKey)).flatMap(e => {
    const d = decisionOf(e, { mode: e.mode, author: e.author, sourceKey: e.idempotencyKey })
    return d ? [{ ...d, derived: true }] : []
  })
  return [...recorded.map(e => ({ ...e.payload, derived: false })), ...derived]
}
