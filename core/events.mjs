// The formats of the events that ADAPTIVE reads, and the two it adds: `operation.result` and `efficiency.decision`.
//
// A format number is carried by the payload (`format`); an event without one is format 1, which is what every older journal holds. A newer format only ADDS optional fields, so a
// reader of an older one is not broken and an older journal is read by the newer code as it is. Nothing is rewritten. A field a mechanism can not state is `null` with a reason, never invented.
// Every event type has a projection in core/state.mjs (these two have an empty one): an event without one would break the replay.
import { need, text } from './validate.mjs'
import { hash } from './util.mjs'

/** The events of ADAPTIVE (§17): their current format, and what each format added to the one before. */
export const EVENT_FORMATS = {
  'routing.decided': { format: 2, added: { 2: ['format', 'organisation', 'policyId', 'unavailable'] } },
  'context.built': { format: 2, added: { 2: ['format', 'chars', 'parts', 'unavailable'] } },
  'competency.observed': { format: 2, added: { 2: ['format', 'evidence'] } },
  'claim.promoted': { format: 2, added: { 2: ['format', 'reason', 'status'] } },
  'operation.result': { format: 1, added: { 1: ['format', 'operation', 'scope', 'outcome', 'result', 'cause', 'reason', 'source', 'resources'] } },
  'recommendation.recorded': { format: 1, added: { 1: ['format', 'recommendation', 'mechanism', 'mode', 'applied', 'source', 'subject', 'recommended', 'basis', 'estimate', 'unavailable'] } },
  'recommendation.outcome': { format: 1, added: { 1: ['format', 'recommendation', 'mechanism', 'applied', 'observed', 'gain'] } },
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

/** `check`: a command the engine ran (or refused, or could not run) on a copy of the project. `activation`: a deterministic activation of the engine that ended without telling what it did,
 *  which is not the same as a check: it says nothing about the work. */
export const OPERATIONS = ['check', 'activation']
export const OUTCOMES = ['completed', 'failed', 'refused', 'unavailable', 'unknown']
export const SCOPES = ['standalone', 'embedded']
export const ORIGINS = ['product', 'environment', 'unknown']
export const CERTAINTIES = ['established', 'uncertain', 'unknown']
/** An operation that did not run to a finding has none. */
const NO_RESULT = ['failed', 'refused', 'unavailable', 'unknown']

/**
 * One `operation.result`, from what the engine says it did. Used by the command `operation.record` and by the commands that end an activation (`activation.finish`, `activation.lost`),
 * so that what an activation ended with and what it ran are stored together, or neither.
 *
 * `outcome` is about the OPERATION: `completed` it ran to an end (whatever it found: the finding is `result`), `failed` it could not be carried out, `refused` it was not run
 * (a command that holds a secret), `unavailable` it could not be run here, `unknown` it may have run but what it found was not recovered. Only a completed operation has a result; none is made up.
 * A passing execution is not a proof: `result.admissible` is true only for a completed pass of a command that is not trivial (`trivial` is kept as it was found).
 * `cause` tells where a failed finding comes from; what is not established is `unknown`, never guessed. `resources`: what the operation took; it happens inside an activation
 * (`accountedIn`), whose own time already contains it, so it is never added to the time of calls.
 * @param {any} state @param {any} payload @returns {import('./validate.mjs').Change}
 */
export function operationChange(state, payload) {
  need(OPERATIONS.includes(payload.operation), `operation: one of ${OPERATIONS.join(', ')}`)
  need(OUTCOMES.includes(payload.outcome), `operation: outcome is one of ${OUTCOMES.join(', ')}`)
  need(SCOPES.includes(payload.scope), `operation: scope is one of ${SCOPES.join(', ')}`)
  const activation = text(payload.activation, 'activation')
  need(state.activation(activation), 'operation: unknown activation')
  const ran = payload.outcome === 'completed'
  need(!ran || typeof payload.result?.pass === 'boolean', 'operation: a completed operation says what it found')
  need(ran || payload.result === undefined || payload.result === null, 'operation: an operation that did not run has no result')
  need(payload.operation === 'check' || !ran, 'operation: only a check has a finding')
  const failed = ran && payload.result.pass === false
  const origin = failed ? (ORIGINS.includes(payload.cause?.origin) ? payload.cause.origin : 'unknown') : null
  const certainty = failed ? (CERTAINTIES.includes(payload.cause?.certainty) ? payload.cause.certainty : 'unknown') : null
  const reason = ran ? null : text(payload.reason, 'reason').slice(0, 300)
  const ms = Number.isFinite(payload.resources?.durationMs) && payload.resources.durationMs >= 0 ? payload.resources.durationMs : null
  const trivial = ran ? payload.result.trivial === true : null
  const admissible = ran ? payload.result.pass === true && !trivial : null
  return { type: 'operation.result', version: 1, payload: {
    format: 1, operation: payload.operation, scope: payload.scope, outcome: payload.outcome, activation, task: payload.task ?? null, revision: payload.revision ?? null,
    action: typeof payload.action === 'string' ? payload.action : null,
    result: ran ? { pass: payload.result.pass, code: Number.isInteger(payload.result.code) ? payload.result.code : null, trivial, admissible,
      ...(admissible ? {} : { inadmissibleBecause: failed ? 'the check failed' : 'the command is trivial: it shows nothing about the work' }) } : null,
    cause: failed ? { origin, certainty, established: certainty === 'established' && origin !== 'unknown', signals: Array.isArray(payload.cause?.signals) ? payload.cause.signals.slice(0, 8).map(String) : [] } : null,
    reason, source: ['author', 'person', 'engine'].includes(payload.source) ? payload.source : null,
    // the command is not repeated here (it is in `check.recorded`, and a command that holds a secret is never kept): only a short fingerprint, taken by the caller, when it ran
    commandRef: ran && typeof payload.commandRef === 'string' ? payload.commandRef.slice(0, 12) : null,
    resources: { durationMs: ms, source: ms === null ? null : 'measured', accountedIn: activation, additive: false, tokens: null, tokensReason: 'a deterministic operation uses no model',
      ...(ms === null ? { unavailable: 'the duration was not measured' } : {}) },
  } }
}

/** The operations an activation ended with, as events: nothing when the journal is not of format 2. @param {any} state @param {string} activation @param {any} operations */
export function endedWith(state, activation, operations) {
  if (!instrumented(state) || operations === undefined || operations === null) return []
  need(Array.isArray(operations) && operations.length <= 50, 'operations: a list of at most 50')
  return operations.map(o => operationChange(state, { ...o, activation }))
}


/**
 * What the engine ran in an activation, as the operations that go with its end: the checks it ran (inside a production activation, or as an activation of its own), the checks it refused
 * or could not run, a technical failure, and, for a deterministic activation that ended without telling, that what it found is unknown. Pure: it reads the activation and what it returned.
 * Nothing is made up. A check that did not run has no result; a deterministic activation that fails is NOT turned into a check (nothing says a command was run): it is an `activation`
 * operation, failed or unknown; the triviality of a command is kept as the adapter found it.
 * @param {{kind?: string, action?: string, task?: string | null, revision?: number | null}} a @param {{status: string, why?: string, output?: any}} done
 */
export function settledOperations(a, done) {
  const standalone = !['cognitive', 'hybrid'].includes(String(a.kind ?? 'cognitive'))
  const output = done.output ?? {}
  const found = []
  if (done.status !== 'ok') {
    if (standalone) found.push({ operation: 'activation', action: a.action, outcome: done.status === 'error' ? 'failed' : 'unknown', source: 'engine',
      reason: done.status === 'error' ? String(done.why ?? 'the activation failed') : `the activation ended without an answer (${done.status}): what it found was not recovered` })
  } else {
    for (const c of Array.isArray(output.checks) ? output.checks : []) found.push({ operation: 'check', outcome: 'completed', result: { pass: !!c.pass, code: c.code ?? null, trivial: c.trivial === true },
      commandRef: typeof c.command === 'string' ? hash(c.command).slice(0, 12) : null, source: c.source ?? 'engine', cause: c.pass ? null : { origin: c.origin, certainty: c.certainty, signals: c.signals }, resources: { durationMs: c.ms } })
    const said = Array.isArray(output.operations) ? output.operations : []
    found.push(...said)
    if (output.unavailable && !said.some(o => o.outcome === 'refused')) found.push({ operation: 'check', outcome: 'unavailable', source: 'engine', reason: String(output.unavailable) })
  }
  return found.map(o => ({ ...o, scope: standalone ? 'standalone' : 'embedded', task: a.task ?? null, revision: a.revision ?? null }))
}

export const eventCommands = {
  'operation.record'({ state, payload, author }) {
    need(author === 'engine', 'operation: only the engine records what it ran')
    return [operationChange(state, payload)]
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
