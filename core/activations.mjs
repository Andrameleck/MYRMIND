// One activation is one call to a model: reserved before, settled after, and `unknown` when its end was not seen.
import { refusal, weigh } from './resources.mjs'
import { notEnforced } from './permissions.mjs'
import { eligibility, KINDS } from './router.mjs'
import { MODEL_KINDS } from './state.mjs'
import { need, id, text, number, list } from './validate.mjs'
import { endedWith } from './events.mjs'
import { SOURCES, HARDWARE } from './measures.mjs'

const ACTIONS = ['explore', 'produce', 'verify', 'repair', 'consolidate', 'reply', 'discuss', 'organize', 'integrate', 'steer', 'decide', 'split']
export const WORK = ['produce', 'repair', 'explore']
export const OUTCOMES = ['ok', 'error', 'limit', 'timeout', 'ended']

const open = (state, name) => {
  const a = state.activation(name)
  need(a, `activation: unknown: ${name}`)
  need(a.state === 'running' || a.state === 'unknown', 'activation: already finished')
  return a
}

export const activationCommands = {
  'activation.start'({ state, payload, now }) {
    const name = id(payload.activation, 'activation')
    need(!state.activation(name), `activation: already exists: ${name}`)
    const kind = payload.kind ?? 'cognitive'
    need(KINDS.includes(kind), `activation: unknown kind: ${kind}`)
    const usesModel = MODEL_KINDS.includes(kind)
    // The engine itself runs what needs no model; a call to a model is always an agent's.
    need(state.agent(payload.agent) || (!usesModel && payload.agent === 'engine'), `agent: unknown: ${payload.agent}`)
    need(ACTIONS.includes(payload.action), `activation: unknown action: ${payload.action}`)
    need(!usesModel || !['dormant', 'archived'].includes(state.agent(payload.agent)?.state), `agent: ${state.agent(payload.agent)?.state}`)
    let model = null
    let estimate = 0
    if (usesModel) {
      model = text(payload.model, 'model')
      estimate = number(payload.estimate, 'estimate', 1)
    } else need(!payload.model && !payload.estimate, `activation: a ${kind} action uses no model and no tokens`)
    const estimateMs = number(payload.estimateMs ?? 0, 'estimateMs', 0)
    const task = payload.task === undefined || payload.task === null ? null : state.task(payload.task)
    need(payload.task === undefined || payload.task === null || task, `task: unknown: ${payload.task}`)
    // Declared resources are the only ones, and the constraints of the mission hold for every retry and fallback.
    if (usesModel && state.params.resources) {
      const resource = state.params.resources.find(r => r.id === model)
      need(resource, `resource: not declared: ${model}`)
      const why = eligibility(task?.requirements ?? {}, resource, state.params.constraints)
      need(!why, `resource: ${why}`)
    }
    const why = refusal(state, { agent: payload.agent, action: payload.action, kind, estimate, estimateMs, model })
    need(!why, why)
    if (state.params.strict) {
      need(payload.capabilities, 'permissions: strict mode needs the capabilities of the adapter')
      const weak = notEnforced(list(state.params.requiredRights, 'requiredRights'), payload.capabilities)
      need(!weak.length, `permissions: not enforced: ${weak.join(', ')}`)
    }
    /** @type {import('./validate.mjs').Change[]} */
    const out = [{ type: 'activation.started', version: task?.revision ?? 1, payload: {
      activation: name, agent: payload.agent, task: task?.id ?? null, revision: task?.revision ?? null, action: payload.action, model, kind, estimate, estimateMs,
      // What follows the call (a thread to answer, a message to post) is journalled: a restart does not lose it.
      follow: payload.follow ?? null } }]
    if (WORK.includes(payload.action)) {
      need(task, 'activation: this action needs a task')
      need(MODEL_KINDS.includes(task.kind) ? usesModel : kind === task.kind, `activation: a ${task.kind} task is not done by a ${kind} action`)
      need(task.lease && task.lease.agent === payload.agent && task.lease.expires > now, 'lease: not held by this agent')
      need(task.state === 'leased', `task: can not start from ${task.state}`)
      out.push({ type: 'task.started', version: task.revision, payload: { task: task.id } })
    }
    if (payload.action === 'integrate') {
      const batch = state.batches.find(b => b.id === payload.follow?.batch && b.state === 'open')
      need(batch && !usesModel, 'activation: an integration check runs without a model on an open batch')
    }
    if (payload.action === 'verify') {
      need(task && (task.state === 'review' || task.state === 'parked'), 'activation: nothing to verify')
      need(!state.inFlight().some(a => a.action === 'verify' && a.task === task.id), 'activation: already being verified')
    }
    return out
  },

  'activation.lost'({ state, payload }) {
    const a = open(state, payload.activation)
    need(a.state === 'running', 'activation: already unknown')
    return [{ type: 'activation.lost', version: 1, payload: { activation: a.id, reason: text(payload.reason ?? 'no handle', 'reason') } }, ...endedWith(state, a.id, payload.operations)]
  },

  'activation.finish'({ state, payload }) {
    const a = open(state, payload.activation)
    need(OUTCOMES.includes(payload.outcome), `activation: unknown outcome: ${payload.outcome}`)
    const usage = payload.usage ?? null
    if (usage) for (const [key, v] of Object.entries(usage)) if (typeof v === 'number') number(v, `usage.${key}`, 0)
    // Raw measures, each optional: what is absent stays unknown.
    need(usage?.source === undefined || SOURCES.includes(usage.source), `usage: source is one of ${SOURCES.join(', ')}`)
    if (usage?.cost) { number(usage.cost.amount, 'usage.cost.amount', 0); text(usage.cost.currency, 'usage.cost.currency') }
    if (usage?.quota) { number(usage.quota.used, 'usage.quota.used', 0); text(usage.quota.unit, 'usage.quota.unit') }
    for (const key of HARDWARE) if (usage?.hardware?.[key] !== undefined) number(usage.hardware[key], `usage.hardware.${key}`, 0)
    const usesModel = MODEL_KINDS.includes(a.kind)
    need(usesModel || !(usage?.input || usage?.output), 'usage: a call without model has no tokens')
    const measured = usesModel ? weigh(usage, state.params.weights) : 0
    /** @type {import('./validate.mjs').Change[]} */
    const out = [{ type: 'activation.finished', version: 1, payload: {
      activation: a.id, outcome: payload.outcome, usage, measured: measured !== null, charged: measured ?? a.estimate,
      verdict: (a.action === 'verify' || a.action === 'integrate') && payload.outcome === 'ok' && ['pass', 'fail'].includes(payload.verdict) ? payload.verdict : null } },
      // what the activation ran is stored with its end, in the same transaction: an interruption can not keep one and lose the other
      ...endedWith(state, a.id, payload.operations)]
    const task = a.task ? state.task(a.task) : null
    // A call that failed gives its task back; a quota or a vanished process is not the fault of the task.
    if (task && WORK.includes(a.action) && payload.outcome !== 'ok' && task.lease?.agent === a.agent && task.revision === a.revision) {
      const attempts = task.attempts + (payload.outcome === 'error' || payload.outcome === 'timeout' ? 1 : 0)
      out.push({ type: 'task.released', version: task.revision, payload: { task: task.id, attempts, state: attempts >= task.maxAttempts ? 'failed' : 'ready' } })
    }
    return out
  },
}
