// The loop: sweep, let the policy propose, start, wait for the next end, settle. Every intent is recorded before the
// call leaves, so that a crash leaves activations that are reconciled, never silently run twice.
import { LEASE_MS } from './tasks.mjs'
import { unmet, failedMandatory } from './missions.mjs'
import { buildContext } from './context.mjs'
import { adaptiveModes } from './adaptive.mjs'
import { instrumented, settledOperations } from './events.mjs'
import { MODEL_KINDS } from './state.mjs'
import { WORK } from './activations.mjs'
import { incident } from './plan.mjs'
import { allowed } from './validation.mjs'
import { decide } from './routing.mjs'
import { route } from './router.mjs'
import { accessOf } from './resources.mjs'
import { choose, lastSession, checkpoint, checkpointText } from './sessions.mjs'

const RENEW_MS = LEASE_MS / 3
const IDLE_MS = 30000
const MAX_IDLE = 40
const IDLE_SLICE_MS = 1000

/**
 * @param {{engine: any, adapter: any, policy: any, mission: string, capabilities?: any,
 *          faults?: {afterRecord?(a: any): void, afterCall?(a: any): void}, maxSteps?: number, deadlineMs?: number, interactive?: boolean, patience?: boolean, interrupted?: () => string | null, fingerprint?: ((path: string) => string | null) | null, unavailable?: () => Set<string>, shape?: (r: any) => any}} options
 * unavailable: accesses (or single configurations) that have used up their quota during this run, or are closed; routing treats them as exhausted (never under a fixed policy, which has no fallback).
 * patience: use the wait a policy sizes for itself (issue #37). false keeps the historical wait of 40 turns, which the experimental references (scripts/ci/core/references.mjs) were recorded with.
 * interrupted: says why the caller wants the run to stop now (a pause, a stop), or null. drive then returns SUSPENDED (cause interrupted) at once and closes nothing: what to do with the mission is the caller's.
 * interactive: a person is there. A mission waiting for them is left open instead of being closed.
 */
export function createRuntime({ engine, adapter, policy, mission, capabilities, faults = {}, maxSteps = 100000, deadlineMs = 3600000, interactive = false, fingerprint = null, unavailable = () => new Set(), shape = r => r, patience = true, interrupted = () => null }) {
  const run = (type, author, payload, key) => engine.execute({ key: key ?? `${mission}:${type}:${engine.lastSeq()}`, type, mission, author, payload })
  const view = () => engine.view(mission)
  /** The fingerprint of a cited file is what the engine reads, not what a model writes: a file it cannot read is not cited. */
  const fingerprints = list => (Array.isArray(list) ? list : []).flatMap(f => { const path = typeof f === 'string' ? f : f?.path; const hash = typeof path === 'string' && fingerprint ? fingerprint(path) : null; return hash ? [{ path, hash }] : [] })

  /** What a check measured, beyond pass or fail: where the fault seems to be, a fingerprint of the failure, the counts of tests. Kept in the journal so that a loop can decide without a model. */
  const detail = c => ({ origin: c.origin ?? null, certainty: c.certainty ?? null, signals: Array.isArray(c.signals) ? c.signals.slice(0, 8) : [], signature: c.signature ?? null, source: c.source ?? null, measure: c.measure ?? null, ms: c.ms ?? null })

  /** What the call changed goes in first: a change out of bounds quarantines the task, whatever the outcome. */
  function observe(a) {
    const changes = view().params.workspace && a.task ? adapter.observe?.(a.id) : null
    if (changes) run('changes.record', 'engine', { activation: a.id, changes }, `changes:${mission}:${a.id}`)
  }

  /** A call that says it can not go on: the task waits, and the request goes up, sideways or to the user. */
  function block(a, task, token, reason) {
    if (!run('task.block', a.agent, { task: task.id, token, reason }, `block:${mission}:${a.id}`).ok) return
    const state = view()
    const boss = state.agents.find(x => x.role === 'orchestrator')
    const to = boss && boss.id !== a.agent ? boss.id : (state.mode === 'hive' && state.agents.some(x => x.id !== a.agent && x.state !== 'dormant') ? { domain: task.domain } : 'user')
    run('message.send', a.agent, { to, intent: 'REQUEST', thread: `blocked-${task.id}-${a.id}`, task: task.id, replyExpected: to !== 'user', content: reason.slice(0, 500) }, `blocked:${mission}:${a.id}`)
  }

  /** What a finished call changes. Keys by activation: doing it twice is harmless. */
  function settle(done) {
    const a = view().activation(done.activation)
    if (!a || (a.state !== 'running' && a.state !== 'unknown')) return
    const task = a.task ? view().task(a.task) : null
    const held = task?.lease?.agent === a.agent && task.revision === a.revision ? task.lease.token : null
    observe(a)
    // What the engine ran goes with the end of the activation, in the same command (see settledOperations)
    const ops = instrumented(view()) ? settledOperations(a, done) : undefined
    run('activation.finish', 'engine', { activation: a.id, outcome: done.status, usage: done.usage ?? null, verdict: done.output?.verdict, ...ops ? { operations: ops } : {} }, `finish:${mission}:${a.id}`)
    if (done.status !== 'ok') return
    const output = done.output ?? {}
    const after = a.follow?.then
    if (after) run(after.type, a.agent, after.payload, `then:${mission}:${a.id}`)
    if (a.action === 'reply') answer(a, output)
    // A planning call has no task of its own: what it lays out goes in as the engine's proposals.
    if (!task) {
      // A split replaces the task it comes from: the parts take over its criteria and, failing their own, its files.
      const split = String(a.follow?.thread ?? '').startsWith('split-') ? view().task(String(a.follow.thread).slice(6)) : null
      const added = (output.plan?.add ?? []).map(found => split ? { ...found, criteria: split.criteria, writeSet: found.writeSet?.length ? found.writeSet : split.writeSet, domain: split.domain, difficulty: Math.max(1, split.difficulty / 2) } : found)
      const proposed = added.filter(found => run('task.propose', 'engine', found, `plan:${mission}:${found.task}`).ok)
      if (split && proposed.length >= 2) run('task.cancel', policy.proposer?.(view(), a) ?? a.agent, { task: split.id, reason: `split into ${proposed.map(t => t.task).join(', ')}` }, `split:${mission}:${a.id}`)
      directives(a, output)
      return
    }
    // A quarantined call contributes nothing: no knowledge, no new task, no delivery.
    if (view().task(task.id).state === 'waiting' && incident(engine.db, mission, view().task(task.id))) return
    if (WORK.includes(a.action) && output.blocked && held !== null) block(a, task, held, String(output.blocked))
    else if (WORK.includes(a.action)) {
      // What an agent reports having learnt, and the sub-problems it found, go in under its name.
      for (const [i, claim] of (output.claims ?? []).entries()) {
        const name = `${a.id}-${mission}-${i}`
        if (run('claim.assert', a.agent, { claim: name, ...claim, ...(claim?.files ? { files: fingerprints(claim.files) } : {}) }, `claim:${mission}:${name}`).ok) run('evidence.attach', a.agent, { claim: name, type: 'report', ref: a.id, revision: 1 }, `evidence:${mission}:${name}`)
      }
      const planner = () => policy.proposer?.(view(), a) ?? a.agent
      for (const [i, c] of (output.plan?.amend ?? []).entries()) run('task.amend', planner(), c, `amend:${mission}:${a.id}:${i}`)
      for (const [i, c] of (output.plan?.cancel ?? []).entries()) run('task.cancel', planner(), c, `cancel:${mission}:${a.id}:${i}`)
      for (const found of [...output.plan?.add ?? [], ...output.discovered ?? []]) run('task.propose', policy.proposer?.(view(), a) ?? a.agent, found, `discover:${mission}:${found.task}`)
      // A stale output is refused by the engine and stays in the journal.
      const delivered = run('task.deliver', a.agent, { task: a.task, revision: a.revision, token: held ?? 0, model: a.model, result: done.output ?? null }, `deliver:${mission}:${a.id}`)
      // What the engine itself ran on this delivery goes into knowledge, on this revision, tied to the files it covered.
      if (delivered.ok) for (const [i, c] of (Array.isArray(output.checks) ? output.checks : []).entries()) {
        run('check.record', 'engine', { ...detail(c), task: a.task, revision: a.revision, activation: a.id, command: c.command, pass: c.pass, trivial: c.trivial === true, code: c.code ?? null, files: fingerprints((output.artifacts ?? []).map(x => String(x).split('@')[0]).filter(p => !/^(report|outside|check):/.test(p))) }, `check:${mission}:${a.id}:${i}`)
      }
    } else if (a.action === 'verify' && done.output?.unavailable) {
      // A check that can not be run here is said once, with its reason, and not asked for again.
      run('task.unverifiable', 'engine', { task: a.task, revision: a.revision, reason: String(done.output.unavailable) }, `unverifiable:${mission}:${a.id}`)
    } else if (a.action === 'verify' && done.output) {
      const test = !MODEL_KINDS.includes(a.kind)
      // What the engine ran for this verification is recorded as checks of the delivered revision (the journal keeps their measures).
      if (test) for (const [i, c] of (Array.isArray(done.output.checks) ? done.output.checks : []).entries()) {
        run('check.record', 'engine', { ...detail(c), task: a.task, revision: a.revision, activation: a.id, command: c.command, pass: c.pass, trivial: false, code: c.code ?? null, files: fingerprints((task.result?.artifacts ?? []).map((/** @type {any} */ x) => String(x).split('@')[0]).filter((/** @type {string} */ p) => !/^(report|outside|check):/.test(p))) }, `vcheck:${mission}:${a.id}:${i}`)
      }
      const author = test ? 'engine' : a.agent
      const method = test ? 'test' : a.agent === task.producer ? 'self' : 'independent_review'
      run('task.verdict', author, { task: a.task, revision: a.revision, method, execution: a.id, verdict: done.output.verdict,
        evidence: done.output.evidence, artifacts: task.result?.artifacts, origin: done.output.origin, rationale: done.output.rationale }, `verdict:${mission}:${a.id}`)
    }
  }

  /** What a model ordered about the organisation: each directive is checked against the state and becomes commands of its
   *  author, which the engine judges as any other; what is refused is recorded with its reason. */
  function directives(a, output) {
    if (!Array.isArray(output.directives) || !output.directives.length || !policy.directives) return
    const { commands, refused } = policy.directives(view(), a, output.directives, engine.db)
    for (const [i, c] of commands.entries()) run(c.type, c.author, c.payload, `dir:${mission}:${a.id}:${i}`)
    for (const [i, r] of refused.entries()) run('directive.refuse', 'engine', { activation: a.id, directive: r.directive, why: r.why }, `refuse:${mission}:${a.id}:${i}`)
  }

  /** The reply to a request for help goes back in its thread. */
  function answer(a, output) {
    const asked = engine.db.prepare("SELECT thread, sender, task FROM messages WHERE mission = ? AND recipient = ? AND intent = 'REQUEST' AND thread = ?").get(mission, a.agent, a.follow?.thread ?? '')
    if (!asked) return
    run('message.send', a.agent, { to: asked.sender, intent: 'INFORM', thread: asked.thread, task: asked.task, content: output.text ?? 'Advice given.' }, `reply:${mission}:${a.id}`)
    // Only a blocked task is freed by an answer: a quarantined one is not.
    if (String(asked.thread).startsWith('blocked-') && view().task(String(asked.task))?.state === 'waiting') run('task.unblock', 'engine', { task: asked.task }, `unblock:${mission}:${a.id}`)
  }

  /** After a restart, or while calls are unknown: ask the adapter what became of them. */
  function reconcile() {
    for (const a of view().inFlight()) {
      const status = adapter.probe(a.id)
      if (status === 'ended') observe(a)
      // The call is over (or gone) and what it found was never seen: for a deterministic one that is said, as unknown. A model call may or may not have run a check: nothing is claimed.
      const gone = !MODEL_KINDS.includes(a.kind) && instrumented(view()) ? { operations: [{ operation: 'activation', action: a.action, outcome: 'unknown', source: 'engine', scope: 'standalone', task: a.task ?? null, revision: a.revision ?? null, reason: 'the activation ended while the engine was not watching: what it found was not recovered' }] } : {}
      if (status === 'ended') run('activation.finish', 'engine', { activation: a.id, outcome: 'ended', usage: null, ...gone }, `finish:${mission}:${a.id}`)
      else if (status === 'unknown' && a.state === 'running') run('activation.lost', 'engine', { activation: a.id, reason: 'no handle', ...gone }, `lost:${mission}:${a.id}`)
    }
  }

  /** A call past its deadline is cancelled. If its end can not be established, it stays unknown and keeps its slot. */
  function expire() {
    for (const a of view().inFlight()) {
      if (a.state !== 'running' || a.kind === 'human' || engine.clock.now() - a.started < deadlineMs) continue
      adapter.cancel(a.id)
      if (adapter.probe(a.id) === 'ended') settle({ activation: a.id, status: 'timeout', usage: null })
      else run('activation.lost', 'engine', { activation: a.id, reason: 'deadline, cancellation not confirmed' }, `lost:${mission}:${a.id}`)
    }
  }

  /** Continue the agent's session or open one; a new one is told where things stand. */
  function session(call) {
    const state = view()
    const resource = state.params.resources?.find(r => r.id === call.model)
    const policy = state.params.sessions ?? 'stateless'
    const last = lastSession(engine.db, mission, call.agent)
    const chosen = choose({ policy, last, resource: call.model, window: resource?.contextWindow, canResume: capabilities?.resume === true && resource?.operational?.resume !== false })
    const id = chosen.resume && last ? last.id : `session-${call.activation}`
    const saved = chosen.resume ? null : checkpoint(state, { agent: call.agent, task: call.task })
    run('session.use', 'engine', { activation: call.activation, session: id, agent: call.agent, resource: call.model, policy, resume: chosen.resume, why: chosen.why, checkpoint: saved }, `session:${mission}:${call.activation}`)
    call.session = { id, resume: chosen.resume }
    if (saved?.calls) {
      const where = checkpointText(saved)
      call.promptParts = [...call.prompt ? call.promptParts ?? [{ name: 'unattributed', chars: call.prompt.length }] : [], { name: 'history', chars: where.length }]
      call.prompt = [call.prompt, where].filter(Boolean).join('\n\n')
    }
  }

  /** Only a person can move this task on. */
  const forUser = t => t.state === 'parked' || (t.state === 'review' && String(allowed(t)) === 'user')
    || (t.state === 'waiting' && (!!incident(engine.db, mission, t) || !!engine.db.prepare("SELECT 1 FROM messages WHERE mission = ? AND task = ? AND intent = 'REQUEST' AND recipient = 'user'").get(mission, t.id)))

  function start(request) {
    const task = request.task ? view().task(request.task) : null
    if (interactive && request.action === 'verify' && task && String(allowed(task)) === 'user') return 'user: this delivery waits for your decision'
    let token = null
    if (WORK.includes(request.action)) {
      const leased = run('task.lease', 'engine', { task: request.task, agent: request.agent })
      if (!leased.ok) return leased.why
      token = view().task(request.task).lease.token
    }
    // the position among the events that decide: an identifier does not change because the journal also describes
    const activation = `act-${engine.logicalSeq() + 1}`
    const { thread, then, ...asked } = request
    // The route is chosen here, the same way for every mode; a strategy only says that a model is needed.
    let routing = null
    if (MODEL_KINDS.includes(request.kind ?? 'cognitive') && view().params.resources) {
      const busy = {}
      for (const x of view().modelCalls()) {
        const access = accessOf(view(), x.model)
        busy[access] = (busy[access] ?? 0) + 1
      }
      const out = unavailable()
      const seen = { ...view(), params: { ...view().params, resources: view().params.resources.map(shape).map(r => out.has(r.group ?? r.id) || out.has(r.id) ? { ...r, quotaUsed: 1 } : r) } }
      routing = decide(engine.db, /** @type {any} */ (seen), { task: request.task, agent: request.agent, estimate: request.estimate, busy })
      if (!routing.resource) {
        if (token !== null) run('task.release', 'engine', { task: request.task, token })
        return `resource: ${routing.reason}`
      }
      request = { ...request, model: routing.resource }
      asked.model = routing.resource
    }
    const { batch } = asked
    delete asked.batch
    if (thread || then || batch) asked.follow = { thread, then, batch }
    const started = run('activation.start', 'engine', { activation, ...asked, capabilities }, `start:${mission}:${activation}`)
    if (!started.ok) {
      if (token !== null) run('task.release', 'engine', { task: request.task, token })
      return started.why
    }
    if (routing) run('routing.record', 'engine', { activation, ...routing }, `routing:${mission}:${activation}`)
    // The adapter receives the whole configuration: model, access and effort, not a name to guess from.
    const call = { activation, ...request, configuration: view().params.resources?.map(shape).find(r => r.id === request.model) ?? null, revision: task?.revision ?? null, scope: task?.requirements?.scope ?? 'task', producer: task?.producer ?? null, result: task?.result ?? null, domain: task?.domain, difficulty: task?.difficulty, deadlineMs: request.deadlineMs ?? deadlineMs }
    // Knowledge is looked up for every call to a model, in every mode, whether the model asks or not.
    if (MODEL_KINDS.includes(request.kind ?? 'cognitive') && view().params.wiki !== false) {
      const context = buildContext(engine.db, view(), { agent: request.agent, task: request.task })
      run('context.record', 'engine', { activation, level: context.level, claims: context.claims, messages: context.messages, tokens: context.tokens, omitted: context.omitted, chars: context.text.length, parts: context.parts }, `context:${mission}:${activation}`)
      call.prompt = context.text
      call.promptParts = context.parts
      call.claims = context.claims
    }
    if (MODEL_KINDS.includes(request.kind ?? 'cognitive')) session(call)
    // Whether anyone has already answered about this task.
    call.advised = !!(task && engine.db.prepare("SELECT 1 FROM messages WHERE mission = ? AND task = ? AND intent = 'INFORM'").get(mission, task.id))
    call.writeSet = task?.writeSet ?? []
    // What was delivered in words, for whoever judges it: a delivery that changes no file is nothing but this.
    if (request.action === 'verify') call.report = task?.result?.report ?? ''
    // The order of the blocks of the prompt, as the mission asked (off: the historical order). The adapter does the rest; nothing here knows how.
    call.contextOrder = adaptiveModes(view().params).context
    // What the code of the call shows, by the information need of the action (independent of the order). The adapter does the rest.
    call.contextSelection = adaptiveModes(view().params).selection
    // What the call may name instead of repeat, when the conversation already holds it (issue #30). The adapter decides, and confirms.
    call.contextDifferential = adaptiveModes(view().params).differential
    // What the model may order, when the organisation lets it decide.
    call.vocabulary = policy.vocabulary?.(view(), request.action) ?? null
    call.debated = !!(task && engine.db.prepare("SELECT 1 FROM decisions WHERE mission = ? AND task = ? AND data LIKE '%\"debated\":true%'").get(mission, task.id))
    // A sub-agent or peer answered a request about this task.
    call.helped = !!(task && engine.db.prepare("SELECT 1 FROM messages WHERE mission = ? AND task = ? AND intent = 'INFORM' AND recipient = ?").get(mission, task.id, request.agent))
    faults.afterRecord?.(call)
    adapter.start(call)
    faults.afterCall?.(call)
    return null
  }

  function outcome(state, refusals) {
    if (!unmet(state).length && !failedMandatory(state).length) return 'SUCCESS'
    if (refusals.some(why => why.startsWith('budget') || why.startsWith('activations'))) return 'BUDGET_EXHAUSTED'
    if (state.tasks.some(t => t.state === 'done')) return 'PARTIAL'
    if (state.tasks.some(t => ['waiting', 'review', 'blocked'].includes(t.state))) return 'BLOCKED'
    return 'FAILED'
  }

  const open = () => view().tasks.some(t => ['ready', 'leased', 'running', 'review', 'waiting'].includes(t.state))

  /** Waits until a time, and says whether nothing happened meanwhile: a new event (a person answering, a stop) cuts the wait short. A virtual clock is moved on, not waited for. */
  async function idleUntil(target) {
    const seq = engine.lastSeq()
    if (typeof engine.clock.advance === 'function') { engine.clock.advance(target); return engine.lastSeq() === seq }
    while (engine.clock.now() < target && engine.lastSeq() === seq && !view().status && !interrupted()) {
      const done = await adapter.next(Math.min(target, engine.clock.now() + IDLE_SLICE_MS))
      if (done) settle(done)
    }
    return engine.lastSeq() === seq
  }

  /** @returns {Promise<{status: string, cause?: string, tasks?: string[], refusals?: string[], unknown?: string[], why?: string, epochs?: number, elapsedMs?: number, residualRisk?: number}>} */
  async function drive() {
    let idle = 0
    /** The current period of inactivity, when the policy sized its patience (see `idleWait`). */
    let quiet = null
    for (let step = 0; step < maxSteps; step++) {
      reconcile()
      if (view().status) return { status: view().status }
      // A pause or a stop asked from outside ends the wait whether or not a call is in flight: nothing is closed here (a pause keeps the mission, a stop is closed by whoever asked for it).
      if (interrupted() && !view().inFlight().length) return { status: 'SUSPENDED', cause: 'interrupted' }
      run('lease.sweep', 'engine', {})
      run('message.sweep', 'engine', {})
      const refusals = []
      let waiting = false
      let plan = {}
      // A ready task that no declared configuration can do is said so once, with every reason, instead of being asked for again and again.
      for (const task of view().tasks) {
        if (task.state !== 'ready' || !MODEL_KINDS.includes(task.kind) || !view().params.resources) continue
        const placed = route(task.requirements ?? {}, view().params.resources.map(shape), view().params.constraints)
        if (!placed.resource && placed.rejected.length) run('task.unplace', 'engine', { task: task.id, rejected: placed.rejected }, `unplace:${mission}:${task.id}:${task.revision}`)
      }
      {
        // Recruit first, then assign: propose again until the policy has no more commands.
        plan = policy.propose(view(), engine)
        for (let i = 0; i < 8 && plan.commands?.length; i++) {
          if (!plan.commands.map(c => run(c.type, c.author, c.payload)).some(r => r.ok)) break
          plan = policy.propose(view(), engine)
        }
        // With every criterion met there is nothing left to call, only batches to integrate.
        waiting = plan.waiting === true
        for (const request of unmet(view()).length || open() ? plan.activations ?? [] : []) {
          const why = start(request)
          if (why) refusals.push(why)
        }
      }
      const flying = view().inFlight()
      if (flying.length) quiet = null
      // Agents may rest with work still open. When the policy says how long to wait (patience), the wait is measured in the occasions it will have to act, not in turns of this loop.
      let structural = false
      let structuralFor = {}
      if (patience && !flying.length && waiting && !refusals.length && plan.patience) {
        const p = plan.patience
        const now = engine.clock.now()
        quiet ??= { since: now, spent: 0, still: 0, counted: new Set() }
        // Two separate accounts. `spent`: the probabilistic cost of epochs where someone could have acted (their product is the residual risk). `still`: the cost of the CONSECUTIVE epochs where nobody could act and nothing time-driven was pending.
        // An epoch where someone could act, or where something was due, breaks the second run: the grace for a structural block is not eaten by earlier chance, and chance is not eaten by the grace.
        if (!quiet.counted.has(p.id)) {
          quiet.counted.add(p.id)
          if (p.structural) quiet.still += p.cost
          else { quiet.still = 0; quiet.spent += p.cost }
        } else if (!p.structural) quiet.still = 0
        const quietFor = () => ({ epochs: quiet.counted.size, elapsedMs: now - quiet.since, residualRisk: Math.exp(-quiet.spent) })
        const blocked = p.structural && quiet.still >= p.budget
        if (blocked || quiet.spent >= p.budget || now - quiet.since >= p.maxMs) {
          // Someone could still have acted (or time could still move the mission): only that nobody did. The mission is left open, with the reason kept in the journal, to be resumed.
          if (!blocked) {
            const why = quietFor()
            run('mission.suspend', 'engine', { cause: 'inactivity', ...why })
            return { status: 'SUSPENDED', cause: 'inactivity', ...why }
          }
          // Nothing admissible for the whole grace and nothing that time can move: the work is structurally blocked. It ends as any end does (a person to answer, or a closing), and says why.
          structural = true
          structuralFor = quietFor()
        } else {
          if (!await idleUntil(Math.min(p.until, quiet.since + p.maxMs))) quiet = null
          continue
        }
      }
      // Without it, a bounded number of turns of a second or so (policies that do not size their patience).
      if (!structural && !flying.length && waiting && !refusals.some(why => why.startsWith('budget') || why.startsWith('activations')) && idle++ < MAX_IDLE) {
        await adapter.next(engine.clock.now() + IDLE_MS)
        continue
      }
      if (flying.length) idle = 0
      if (!flying.length) {
        if (interactive && unmet(view()).length && view().tasks.some(forUser)) return { status: 'WAITING_USER', tasks: view().tasks.filter(forUser).map(t => t.id), refusals }
        const status = outcome(view(), refusals)
        run('mission.close', 'engine', { status, ...structural ? { cause: 'structural' } : {} })
        return { status, refusals, ...structural ? { cause: 'structural', ...structuralFor } : {} }
      }
      const done = await adapter.next(engine.clock.now() + RENEW_MS)
      if (done) settle(done)
      else if (flying.every(a => a.state === 'unknown')) return { status: 'SUSPENDED', unknown: flying.map(a => a.id) }
      expire()
      for (const task of view().tasks) {
        if (task.lease && view().inFlight().some(a => a.task === task.id && a.state === 'running')) run('lease.renew', 'engine', { task: task.id, token: task.lease.token })
      }
    }
    return { status: 'SUSPENDED', why: 'step limit' }
  }

  return { drive, reconcile, settle, start }
}
