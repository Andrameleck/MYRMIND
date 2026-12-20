// Task state machine: dependencies, write sets, leases with fencing tokens, proofs.
import { HELD, MODEL_KINDS } from './state.mjs'
import { requirements } from './router.mjs'
import { failureClaim, resultClaim, checkClaim, getClaim } from './knowledge.mjs'
import { ineligibility, inScope } from './competency.mjs'
import { allowed, proven, METHODS } from './validation.mjs'
import { canonical } from './util.mjs'
import { Reject, need, id, text, list, int, number } from './validate.mjs'
import { KINDS as LOOP_KINDS, proofFromJournal, checkHistory } from './loop.mjs'
import { judgedOrigin, originOfChecks, proofOf } from './observations.mjs'

export const LEASE_MS = 120000
const MAX_ATTEMPTS = 3

/** A write set that covers the whole project. */
export const ALL = './'
/** A path inside the repository, or a directory ending with "/". */
export function path(value) {
  const p = text(value, 'path')
  if (p === ALL) return p
  need(!p.startsWith('/') && !p.includes('\\') && !/^[A-Za-z]:/.test(p) && p.split('/').every((s, i, all) => s !== '.' && s !== '..' && (s !== '' || i === all.length - 1)),
    `path: not a relative path inside the repository: ${p}`)
  return p
}
export const overlap = (a, b) => a.some(x => b.some(y => x === ALL || y === ALL || x === y || (x.endsWith('/') && y.startsWith(x)) || (y.endsWith('/') && x.startsWith(y))))

const knownTask = (state, name) => {
  const task = state.task(name)
  need(task, `task: unknown: ${name}`)
  return task
}

/** The state a task falls back to when its holder leaves. */
function release(task, counts) {
  const attempts = task.attempts + (counts ? 1 : 0)
  return { type: 'task.released', payload: { task: task.id, attempts, state: attempts >= task.maxAttempts ? 'failed' : 'ready' }, version: task.revision }
}

/**
 * Where a failure comes from, as far as it is established. A check run by the engine was diagnosed when it ran (core/diagnosis.mjs): the origin is that of the failed
 * checks of this revision, and when they disagree or none was diagnosed it stays unknown. A refusal by another agent or by the person is a judgement of the deliverable.
 * A success has no origin. Nothing is guessed.
 */
function failureOrigin(o) {
  const { origin, certainty } = failureDiagnosis(o)
  return { origin, certainty }
}

/**
 * The same diagnosis with the signature that is the evidence OF IT. The signature is that of the failed deterministic checks of the revision when they all show the
 * same one; it goes with a diagnosis only if the diagnosis is theirs: a test's, or a review's whose origin is the one the checks established. A review that
 * attributes the failure to something else than the checks did gets no signature (null): the signature is not evidence of that origin.
 */
function failureDiagnosis({ db, mission, task, method, passed, claim }) {
  if (passed || method === 'self') return { origin: null, certainty: null, signature: null }
  const failed = checkHistory(db, mission, task.id).filter(c => c.revision === task.revision && !c.pass && !c.trivial)
  const signatures = new Set(failed.map(c => c.signature ?? null))
  const shared = signatures.size === 1 ? [...signatures][0] : null
  const established = failed.length ? originOfChecks(failed) : null
  if (method === 'test') return { ...established ?? { origin: 'unknown', certainty: 'uncertain' }, signature: shared }
  const judged = judgedOrigin({ ...claim, established })
  const theirs = established && established.certainty === 'established' && established.origin === judged.origin
  return { ...judged, signature: theirs ? shared : null }
}

/** Refused deliveries and failed calls of one agent on one task. Attempts are counted whatever the origin: this is a limit on tries, not an estimate of competence. */
export const failures = (state, db, mission, agent, task) =>
  state.activations.filter(a => a.agent === agent && a.task === task && ['error', 'timeout'].includes(a.state)).length +
  Number(db.prepare('SELECT COUNT(*) AS n FROM observations WHERE mission = ? AND agent = ? AND task = ? AND ok = 0').get(mission, agent, task)?.n)

export const taskCommands = {
  'task.propose'({ state, payload }) {
    const name = id(payload.task, 'task')
    need(!state.task(name), `task: already exists: ${name}`)
    const deps = [...new Set(list(payload.deps, 'deps'))]
    for (const d of deps) need(state.task(d), `task: unknown dependency: ${d}`) // existing only: the graph stays acyclic
    const criteria = list(payload.criteria, 'criteria')
    for (const c of criteria) need(state.criteria.some(k => k.id === c), `task: unknown criterion: ${c}`)
    const ready = deps.every(d => state.task(d).state === 'done')
    const needs = requirements(payload.requirements ?? {})
    return [{ type: 'task.proposed', version: 1, payload: {
      title: payload.title === undefined ? name : text(payload.title, 'title'), kind: needs.kind, requirements: needs,
      task: name, deps, criteria, state: ready ? 'ready' : 'blocked',
      writeSet: list(payload.writeSet, 'writeSet').map(path), readSet: list(payload.readSet, 'readSet').map(path),
      critical: payload.critical === true, peerReview: payload.peerReview === true,
      difficulty: number(payload.difficulty ?? 1, 'difficulty', 0), domain: text(payload.domain ?? 'general', 'domain'),
      maxAttempts: int(payload.maxAttempts ?? MAX_ATTEMPTS, 'maxAttempts', 1),
    } }]
  },

  'task.lease'({ state, payload, now, db, mission }) {
    const task = knownTask(state, payload.task)
    need(state.agent(payload.agent) || (payload.agent === 'engine' && !MODEL_KINDS.includes(task.kind)), `agent: unknown: ${payload.agent}`)
    need(!['dormant', 'archived'].includes(state.agent(payload.agent)?.state), `agent: ${state.agent(payload.agent)?.state}`)
    // The mandate in force now, not the one that stood when the task was given.
    const holder = state.agent(payload.agent)
    need(state.mode !== 'squad' || !holder || inScope(task.writeSet, holder.profile?.mandate?.scope ?? []), 'mandate: does not cover the files')
    need(task.state === 'ready', `task: not ready (${task.state})`)
    const flying = state.inFlight()
    need(!flying.some(a => a.task === task.id), 'task: an activation on it has not ended; reconcile it first')
    const busy = state.tasks.filter(t => t.id !== task.id && (HELD.includes(t.state) || flying.some(a => a.task === t.id && a.action !== 'verify')))
    const clash = busy.find(t => overlap(t.writeSet, task.writeSet))
    need(!clash, `files: write set overlaps task ${clash?.id}`)
    /** @type {import('./validate.mjs').Change[]} */
    const out = [{ type: 'task.leased', version: task.revision, payload: { task: task.id, agent: payload.agent, expires: now + LEASE_MS } }]
    // Its files are about to change: a parked delivery over them can no longer be validated as it is.
    for (const t of state.tasks) if (t.state === 'parked' && overlap(t.writeSet, task.writeSet)) out.push({ type: 'task.overtaken', version: t.revision, payload: { task: t.id, by: task.id } })
    // In delegation a sub-agent works inside a batch, and stays isolated until the join.
    if (state.mode === 'subagents' && state.agent(payload.agent)?.role === 'worker') {
      const batch = state.batches.find(b => b.state === 'open' && b.tasks.includes(task.id))
      need(batch, 'delegation: this task is in no open batch')
      const mandate = state.agent(payload.agent).profile?.mandate
      need(mandate?.task === task.id && inScope(task.writeSet, mandate.scope), 'mandate: this sub-agent has none for this task')
      need(failures(state, db, mission, payload.agent, task.id) < mandate.maxAttempts, 'mandate: its attempts are used up')
      out.push({ type: 'batch.entered', version: task.revision, payload: { batch: batch.id, agent: payload.agent } })
    }
    return out
  },

  'lease.renew'({ state, payload, now }) {
    const task = knownTask(state, payload.task)
    need(task.lease && task.lease.token === payload.token, 'lease: stale token')
    need(task.lease.expires > now, 'lease: expired')
    return [{ type: 'lease.renewed', version: task.revision, payload: { task: task.id, expires: now + LEASE_MS } }]
  },

  'lease.sweep'({ state, now }) {
    const out = []
    for (const task of state.tasks) {
      if (!task.lease || task.lease.expires > now) continue
      // The process may still be alive: its slot stays taken until its end is established.
      for (const a of state.inFlight()) if (a.task === task.id && a.state === 'running') out.push({ type: 'activation.lost', version: task.revision, payload: { activation: a.id, reason: 'lease expired' } })
      out.push(release(task, true))
    }
    return out
  },

  /** The orchestrator decides who; the engine refuses a choice that is not eligible. */
  'task.assign'({ state, payload, author, db }) {
    need(state.mode === 'squad' && state.agent(author)?.role === 'orchestrator', 'team: only the orchestrator assigns')
    const task = knownTask(state, payload.task)
    need(!task.lease && task.state !== 'done', `task: can not be assigned while ${task.state}`)
    const agent = state.agent(payload.agent)
    need(agent, `agent: unknown: ${payload.agent}`)
    const why = ineligibility(db, agent, task)
    need(!why, `assignment: ${why}`)
    return [{ type: 'task.assigned', version: task.revision, payload: { task: task.id, agent: agent.id } }]
  },

  /** The old mandate on the task is revoked before the new holder gets it. */
  'task.transfer'(ctx) {
    const { state, payload } = ctx
    const task = knownTask(state, payload.task)
    text(payload.reason, 'reason')
    need(!state.inFlight().some(a => a.task === task.id), 'task: a call on it has not ended')
    const assigned = taskCommands['task.assign']({ ...ctx, state: { ...state, task: () => ({ ...task, lease: null }) } })
    return task.lease ? [release(task, false), ...assigned] : assigned
  },

  'task.release'({ state, payload }) {
    const task = knownTask(state, payload.task)
    need(task.lease && task.lease.token === payload.token, 'lease: stale token')
    return [release(task, false)]
  },

  'task.block'({ state, payload, author }) {
    const task = knownTask(state, payload.task)
    need(task.lease && task.lease.agent === author && task.lease.token === payload.token, 'lease: stale token')
    return [{ type: 'task.blocked', version: task.revision, payload: { task: task.id, reason: text(payload.reason, 'reason') } }]
  },

  /** No configuration can do this task: the engine says so, with every rejection, and the task waits for a person or a new plan. Nothing is widened. */
  'task.unplace'({ state, payload, author }) {
    need(author === 'engine', 'task: only the engine places tasks')
    const task = knownTask(state, payload.task)
    need(task.state === 'ready', `task: a ${task.state} task is not unplaceable`)
    const rejected = (Array.isArray(payload.rejected) ? payload.rejected : []).slice(0, 20).map(r => ({ resource: text(r.resource, 'resource'), why: text(r.why, 'why') }))
    need(rejected.length, 'task: unplaceable needs the reasons')
    return [{ type: 'task.unplaceable', version: task.revision, payload: { task: task.id, requirements: task.requirements, rejected, reason: `no configuration can do this task: ${[...new Set(rejected.map(r => r.why))].join('; ')}` } }]
  },

  /** A check that nothing here can run (no command, no sandbox): said once, with the reason. An optional check of the whole project is dropped
   *  as an extra; a mandatory one, or the check of a task, leaves it waiting (unverified, blocked), never accepted on nothing. */
  'task.unverifiable'({ state, payload, author }) {
    need(author === 'engine', 'task: only the engine says a check can not be run')
    const task = knownTask(state, payload.task)
    need(task.state === 'review' || task.state === 'parked', `task: a ${task.state} task is not waiting for a check`)
    need(task.revision === payload.revision, `task: revision ${task.revision} expected, got ${payload.revision}`)
    return [{ type: 'task.unverifiable', version: task.revision, payload: { task: task.id, revision: task.revision, scope: task.requirements?.scope ?? 'task', mandatory: task.requirements?.mandatory === true, reason: text(payload.reason, 'reason').slice(0, 500) } }]
  },

  /** What the engine ran on a delivery: a pass is a result claim, a failure a failure claim, never the reverse; both on this revision. */
  'check.record'({ state, payload, author, db, mission }) {
    need(author === 'engine', 'check: only the engine records what it ran')
    const task = knownTask(state, payload.task)
    need(task.revision === payload.revision && (task.state === 'review' || task.state === 'parked'), 'check: not the delivered revision')
    need(typeof payload.pass === 'boolean', 'check: pass is true or false')
    const m = payload.measure && Number.isFinite(payload.measure.pass) && Number.isFinite(payload.measure.fail) ? { pass: payload.measure.pass, fail: payload.measure.fail } : null
    const recorded = { type: 'check.recorded', version: task.revision, payload: { task: task.id, revision: task.revision, activation: text(payload.activation, 'activation'), command: text(payload.command, 'command').slice(0, 300), pass: payload.pass, trivial: payload.trivial === true,
      code: payload.code ?? null, origin: typeof payload.origin === 'string' ? payload.origin : null, certainty: typeof payload.certainty === 'string' ? payload.certainty : null, signals: Array.isArray(payload.signals) ? payload.signals.slice(0, 8).map(s => String(s).slice(0, 40)) : [],
      signature: typeof payload.signature === 'string' ? payload.signature.slice(0, 40) : null, source: payload.source === 'person' || payload.source === 'author' ? payload.source : null, measure: m, ms: Number.isFinite(payload.ms) ? payload.ms : null } }
    return [recorded, ...checkClaim(db, { task, mission, activation: text(payload.activation, 'activation'), command: text(payload.command, 'command').slice(0, 300), pass: payload.pass, trivial: payload.trivial === true, code: payload.code ?? null, files: payload.files ?? [], origin: recorded.payload.origin, certainty: recorded.payload.certainty, signature: recorded.payload.signature })]
  },

  'task.unblock'({ state, payload }) {
    const task = knownTask(state, payload.task)
    need(task.state === 'waiting', `task: not waiting (${task.state})`)
    return [{ type: 'task.ready', version: task.revision, payload: { task: task.id } }]
  },

  'task.deliver'({ state, payload, author, now, db, mission }) {
    const task = knownTask(state, payload.task)
    need(task.lease && task.lease.agent === author, 'lease: not held by the author')
    need(task.lease.token === payload.token, 'lease: stale token')
    need(task.lease.expires > now, 'lease: expired')
    need(task.revision === payload.revision, `task: revision ${task.revision} expected, got ${payload.revision}`)
    need(task.state === 'running' || task.state === 'leased', `task: can not deliver from ${task.state}`)
    // With a real workspace, nothing is published before what the call changed has been observed.
    if (state.params.workspace && MODEL_KINDS.includes(task.kind)) {
      need(state.activations.some(a => a.task === task.id && a.agent === author && a.revision === task.revision && a.changes), 'perimeter: the changes of this call were not observed')
    }
    // A result has a shape: an object of modest size, its artifacts a list of short names. Anything else is refused whole.
    const result = payload.result
    need(result === undefined || result === null || (typeof result === 'object' && !Array.isArray(result)), 'result: an object, or nothing')
    need(JSON.stringify(result ?? null).length <= 65536, 'result: at most 64 KiB; refer to files')
    need(result?.artifacts === undefined || (Array.isArray(result.artifacts) && result.artifacts.length <= 200 && result.artifacts.every(a => typeof a === 'string' && a.length <= 400)), 'result: artifacts are a list of names')
    const holder = state.agent(author)
    need(state.mode !== 'squad' || !holder || inScope(task.writeSet, holder.profile?.mandate?.scope ?? []), 'mandate: no longer covers the files')
    // The same work handed in again after a refusal is no progress: it stops here instead of being checked for ever.
    const print = payload.result?.fingerprint
    if (print && task.revision > 1 && db.prepare("SELECT payload FROM events WHERE mission = ? AND type = 'task.delivered'").all(mission)
      .map(r => JSON.parse(String(r.payload))).some(d => d.task === task.id && d.result?.fingerprint === print)) {
      return [{ type: 'task.stalled', version: task.revision, payload: { task: task.id, fingerprint: print } },
        { type: 'user.notified', version: task.revision, payload: { task: task.id, reason: 'The same result was handed in again after a refusal: the approach has to change.' } }]
    }
    // Validation impossible in this mode: keep responsibility and the proof requirement, give the files back.
    const park = task.peerReview && state.mode === 'agent'
    const model = MODEL_KINDS.includes(task.kind) ? text(payload.model, 'model') : null
    /** @type {import('./validate.mjs').Change[]} */
    const out = [{ type: 'task.delivered', version: task.revision, payload: { task: task.id, agent: author, model, result: payload.result ?? null, park } }]
    if (park) out.push({ type: 'user.notified', version: task.revision, payload: { task: task.id, reason: 'This task needs a review by another agent. Solo recruits none: its criteria stay unmet. Its files are released.' } })
    return out
  },

  /** What the loop decided for a delivery, from what the engine measured: repair (the delivery is refused with the check as evidence), accept (the check passed:
   *  an internal validation, not the acceptance of a person), or stop (said, with its kind and reason). Engine only; every decision is journaled. */
  'loop.decide'({ state, payload, author, db, mission }) {
    need(author === 'engine', 'loop: only the engine decides the loop')
    const task = knownTask(state, payload.task)
    const d = payload.decision
    need(d && ['repair', 'accept', 'stop'].includes(d.action) && LOOP_KINDS.includes(d.kind), 'loop: a decision is repair, accept or stop, with a known kind')
    need(Number.isInteger(payload.revision) && payload.revision <= task.revision, 'loop: the revision decided on is not one of this task')
    need(['review', 'ready'].includes(task.state), `loop: a ${task.state} task is not decided on`)
    const reason = text(d.reason, 'reason').slice(0, 300)
    const decided = { type: 'loop.decided', version: task.revision, payload: { task: task.id, revision: payload.revision, action: d.action, kind: d.kind, reason, certainty: d.certainty === 'uncertain' ? 'uncertain' : 'established',
      repairs: Number.isInteger(d.repairs) ? d.repairs : 0, regressed: d.regressed === true, changeApproach: d.changeApproach === true, origin: typeof d.origin === 'string' ? d.origin : null, signature: typeof d.signature === 'string' ? d.signature.slice(0, 40) : null,
      // how sure the DIAGNOSIS was, apart from how sure the decision to repair is (`certainty`): a repair is decided on an uncertain origin, which stays uncertain
      diagnosisCertainty: typeof d.diagnosisCertainty === 'string' ? d.diagnosisCertainty : null,
      // what kind of proof stands behind an acceptance (see core/loop.mjs): computed from the checks of this revision in the journal, whatever the decision declares
      proof: d.action === 'accept' ? proofFromJournal(checkHistory(db, mission, task.id), payload.revision) : null } }
    /** @type {import('./validate.mjs').Change[]} */
    const out = [decided]
    if (d.action === 'repair' && task.state === 'review') {
      // the engine's own failed check is the refusal; the author is told by the next activation, with the real output
      const evidence = [`engine check failed on revision ${payload.revision}: ${reason}`]
      out.push({ type: 'task.refused', version: task.revision, payload: { task: task.id, attempts: task.attempts + 1, revision: task.revision + 1, state: 'ready', reviewer: 'engine', method: 'test', evidence } },
        ...failureClaim(db, { state, task, mission, author: 'engine', method: 'test', evidence, diagnosis: { origin: d.origin, certainty: d.diagnosisCertainty, signature: d.signature } }))
    }
    if (d.action === 'stop') {
      // a task that was already refused is held, with a reason, until a person looks: it is not asked again
      if (task.state === 'ready') out.push({ type: 'task.stalled', version: task.revision, payload: { task: task.id, fingerprint: null } })
      out.push({ type: 'user.notified', version: task.revision, payload: { task: task.id, reason: `Stopped (${d.kind}): ${reason}` } })
    }
    if (d.action === 'accept' && Number(d.repairs) > 0) {
      const name = `fix-${mission}-${task.id}-${payload.revision}`
      const failed = checkHistory(db, mission, task.id).filter(c => !c.pass && !c.trivial)
      if (!getClaim(db, name) && failed.length) out.push(
        { type: 'claim.asserted', version: 1, payload: { claim: name, author: task.producer, scope: 'mission', kind: 'method', conditions: { mission, task: task.id, revision: payload.revision }, files: [], batch: null, reviewAfter: null,
          text: `A check that failed (${[...new Set(failed.map(c => c.signature).filter(Boolean))].slice(0, 3).join(', ') || 'no fingerprint'}) was repaired in ${d.repairs} attempt(s): task "${task.title}" passes \`${failed.at(-1)?.command ?? ''}\` as of revision ${payload.revision}.` } },
        { type: 'evidence.attached', version: 1, payload: { evidence: `evidence-${name}`, claim: name, revision: 1, type: 'verdict', ref: `engine check on revision ${payload.revision}`, author: 'engine', strength: 3 } })
    }
    return out
  },

  'task.verdict'({ state, payload, author, db, mission }) {
    const task = knownTask(state, payload.task)
    need(task.state === 'review' || task.state === 'parked', `task: not in review (${task.state})`)
    need(task.revision === payload.revision, `task: revision ${task.revision} expected, got ${payload.revision}`)
    const { verdict, method } = payload
    need(verdict === 'pass' || verdict === 'fail', 'verdict: pass or fail')
    if (!METHODS.includes(method)) throw new Reject(`review: unknown method: ${method}`)
    if (method === 'self') need(author === task.producer, 'review: a self-check is made by the producer')
    if (method === 'independent_review') need(state.agent(author) && author !== task.producer, 'review: another agent is required')
    if (method === 'test') need(author === 'engine', 'review: only the engine reports a test it ran')
    if (method === 'user') need(author === 'user', 'review: only the user reports their own decision')
    const execution = proven({ state, task, author, method, verdict, execution: payload.execution })
    const evidence = list(payload.evidence, 'evidence')
    if (verdict === 'pass') {
      need(evidence.length > 0, 'proof: a pass needs evidence')
      if (task.state === 'parked') {
        need(!task.overtaken, `proof: the files changed since the delivery (task ${task.overtaken}); reopen the task`)
        const delivered = task.result?.artifacts
        need(!delivered || canonical(delivered) === canonical(payload.artifacts), 'proof: check the fingerprints that were delivered')
      }
      // A refusal is always heard; only a pass has to be strong enough.
      need(allowed(task).includes(method), task.peerReview ? 'proof: this task needs a review by another agent' : `proof: this task is validated by ${allowed(task).join(' or ')}, not ${method}`)
      // The mandate in force at publication, against the files really changed.
      const holder = state.agent(task.producer)
      if (state.mode === 'squad' && holder) need(inScope(task.writeSet, holder.profile?.mandate?.scope ?? []), 'mandate: no longer covers the files')
      need(!(method === 'self' && task.critical && state.mode !== 'agent'), 'proof: a critical task is not checked by its producer')
    }
    const passed = verdict === 'pass'
    // Competence is that of an agent with a model: a script or a person has none to estimate here.
    /** @type {import('./validate.mjs').Change[]} */
    // Facts only: what showed it (proof), and for a failure where it comes from. Whether it counts in an estimate is decided by core/observations.mjs, when projected.
    const observed = task.model ? [{ type: 'competency.observed', version: task.revision, payload: {
      agent: task.producer, model: task.model, domain: task.domain, difficulty: task.difficulty, ok: passed,
      quality: payload.quality === undefined ? null : number(payload.quality, 'quality', 0), method, task: task.id, revision: task.revision,
      format: 2, evidence: { activation: execution ?? null, method, revision: task.revision }, proof: proofOf(method), ...failureOrigin({ db, mission, task, method, passed, claim: { origin: payload.origin, rationale: payload.rationale } }), activation: execution } }] : []
    if (passed) {
      /** @type {import('./validate.mjs').Change[]} */
      const out = [{ type: 'task.accepted', version: task.revision, payload: { task: task.id, proof: { method, reviewer: author, evidence, execution, revision: task.revision } } }, ...observed, ...method === 'test' ? resultClaim(db, { state, task, mission, execution }) : []]
      for (const t of state.tasks) {
        if (t.state === 'blocked' && t.deps.every(d => d === task.id || state.task(d).state === 'done')) out.push({ type: 'task.ready', version: t.revision, payload: { task: t.id } })
      }
      return out
    }
    const attempts = task.attempts + 1
    return [{ type: 'task.refused', version: task.revision, payload: {
      task: task.id, attempts, revision: task.revision + 1, state: attempts >= task.maxAttempts ? 'failed' : 'ready',
      reviewer: author, method, evidence } }, ...observed, ...failureClaim(db, { state, task, mission, author, method, evidence, diagnosis: failureDiagnosis({ db, mission, task, method, passed, claim: { origin: payload.origin, rationale: payload.rationale } }) })]
  },
}
