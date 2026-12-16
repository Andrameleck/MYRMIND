// The loop: sweep, let the policy propose, start, wait for the next end, settle. Every intent is recorded before the
// call leaves, so that a crash leaves activations that are reconciled, never silently run twice.
import { LEASE_MS } from './tasks.mjs'
import { unmet } from './missions.mjs'
import { buildContext } from './context.mjs'
import { MODEL_KINDS } from './state.mjs'

const RENEW_MS = LEASE_MS / 3

/**
 * @param {{engine: any, adapter: any, policy: any, mission: string, capabilities?: any,
 *          faults?: {afterRecord?(a: any): void, afterCall?(a: any): void}, maxSteps?: number, deadlineMs?: number}} options
 */
export function createRuntime({ engine, adapter, policy, mission, capabilities, faults = {}, maxSteps = 100000, deadlineMs = 3600000 }) {
  const run = (type, author, payload, key) => engine.execute({ key: key ?? `${mission}:${type}:${engine.lastSeq()}`, type, mission, author, payload })
  const view = () => engine.view(mission)

  /** What a finished call changes. Keys by activation: doing it twice is harmless. */
  function settle(done) {
    const a = view().activation(done.activation)
    if (!a || (a.state !== 'running' && a.state !== 'unknown')) return
    const task = a.task ? view().task(a.task) : null
    const held = task?.lease?.agent === a.agent && task.revision === a.revision ? task.lease.token : null
    run('activation.finish', 'engine', { activation: a.id, outcome: done.status, usage: done.usage ?? null }, `finish:${mission}:${a.id}`)
    if (done.status !== 'ok' || !task) return
    if (a.action === 'produce' || a.action === 'repair') {
      // A stale output is refused by the engine and stays in the journal.
      run('task.deliver', a.agent, { task: a.task, revision: a.revision, token: held ?? 0, model: a.model, result: done.output ?? null }, `deliver:${mission}:${a.id}`)
    } else if (a.action === 'verify' && done.output) {
      const test = !MODEL_KINDS.includes(a.kind)
      const author = test ? 'engine' : a.agent
      const method = test ? 'test' : a.agent === task.producer ? 'self' : 'independent_review'
      run('task.verdict', author, { task: a.task, revision: a.revision, method, execution: test ? a.id : undefined, verdict: done.output.verdict,
        evidence: done.output.evidence, artifacts: task.result?.artifacts }, `verdict:${mission}:${a.id}`)
    }
  }

  /** After a restart, or while calls are unknown: ask the adapter what became of them. */
  function reconcile() {
    for (const a of view().inFlight()) {
      const status = adapter.probe(a.id)
      if (status === 'ended') run('activation.finish', 'engine', { activation: a.id, outcome: 'ended', usage: null }, `finish:${mission}:${a.id}`)
      else if (status === 'unknown' && a.state === 'running') run('activation.lost', 'engine', { activation: a.id, reason: 'no handle' }, `lost:${mission}:${a.id}`)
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

  function start(request) {
    const task = request.task ? view().task(request.task) : null
    let token = null
    if (request.action === 'produce' || request.action === 'repair') {
      const leased = run('task.lease', 'engine', { task: request.task, agent: request.agent })
      if (!leased.ok) return leased.why
      token = view().task(request.task).lease.token
    }
    const activation = `act-${engine.lastSeq() + 1}`
    const started = run('activation.start', 'engine', { activation, ...request, capabilities }, `start:${mission}:${activation}`)
    if (!started.ok) {
      if (token !== null) run('task.release', 'engine', { task: request.task, token })
      return started.why
    }
    const call = { activation, ...request, revision: task?.revision ?? null, producer: task?.producer ?? null, result: task?.result ?? null, domain: task?.domain, difficulty: task?.difficulty, deadlineMs: request.deadlineMs ?? deadlineMs }
    // Knowledge is looked up for every call to a model, in every mode, whether the model asks or not.
    if (MODEL_KINDS.includes(request.kind ?? 'cognitive') && view().params.wiki !== false) {
      const context = buildContext(engine.db, view(), { agent: request.agent, task: request.task })
      run('context.record', 'engine', { activation, level: context.level, claims: context.claims, messages: context.messages, tokens: context.tokens, omitted: context.omitted }, `context:${mission}:${activation}`)
      call.prompt = context.text
      call.knowledge = context.claims.length
    }
    faults.afterRecord?.(call)
    adapter.start(call)
    faults.afterCall?.(call)
    return null
  }

  function outcome(state, refusals) {
    if (!unmet(state).length) return 'SUCCESS'
    if (refusals.some(why => why.startsWith('budget') || why.startsWith('activations'))) return 'BUDGET_EXHAUSTED'
    if (state.tasks.some(t => t.state === 'done')) return 'PARTIAL'
    if (state.tasks.some(t => ['waiting', 'review', 'blocked'].includes(t.state))) return 'BLOCKED'
    return 'FAILED'
  }

  async function drive() {
    for (let step = 0; step < maxSteps; step++) {
      reconcile()
      if (view().status) return { status: view().status }
      run('lease.sweep', 'engine', {})
      run('message.sweep', 'engine', {})
      const refusals = []
      {
        // Recruit first, then assign: propose again until the policy has no more commands.
        let plan = policy.propose(view(), engine)
        for (let i = 0; i < 8 && plan.commands?.length; i++) {
          if (!plan.commands.map(c => run(c.type, c.author, c.payload)).some(r => r.ok)) break
          plan = policy.propose(view(), engine)
        }
        // With every criterion met there is nothing left to call, only batches to integrate.
        for (const request of unmet(view()).length ? plan.activations ?? [] : []) {
          const why = start(request)
          if (why) refusals.push(why)
        }
      }
      const flying = view().inFlight()
      if (!flying.length) {
        const status = outcome(view(), refusals)
        run('mission.close', 'engine', { status })
        return { status, refusals }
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
