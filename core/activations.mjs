// One activation is one call to a model: reserved before, settled after, and `unknown` when its end was not seen.
import { refusal, weigh } from './resources.mjs'
import { notEnforced } from './permissions.mjs'
import { need, id, text, number, list } from './validate.mjs'

const ACTIONS = ['explore', 'produce', 'verify', 'repair', 'consolidate', 'reply', 'discuss', 'organize']
const WORK = ['produce', 'repair']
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
    need(state.agent(payload.agent), `agent: unknown: ${payload.agent}`)
    need(ACTIONS.includes(payload.action), `activation: unknown action: ${payload.action}`)
    const model = text(payload.model, 'model')
    const estimate = number(payload.estimate, 'estimate', 1)
    const why = refusal(state, { agent: payload.agent, action: payload.action, estimate })
    need(!why, why)
    if (state.params.strict) {
      need(payload.capabilities, 'permissions: strict mode needs the capabilities of the adapter')
      const weak = notEnforced(list(state.params.requiredRights, 'requiredRights'), payload.capabilities)
      need(!weak.length, `permissions: not enforced: ${weak.join(', ')}`)
    }
    const task = payload.task === undefined || payload.task === null ? null : state.task(payload.task)
    need(payload.task === undefined || payload.task === null || task, `task: unknown: ${payload.task}`)
    /** @type {import('./validate.mjs').Change[]} */
    const out = [{ type: 'activation.started', version: task?.revision ?? 1, payload: {
      activation: name, agent: payload.agent, task: task?.id ?? null, revision: task?.revision ?? null, action: payload.action, model, estimate } }]
    if (WORK.includes(payload.action)) {
      need(task, 'activation: this action needs a task')
      need(task.lease && task.lease.agent === payload.agent && task.lease.expires > now, 'lease: not held by this agent')
      need(task.state === 'leased', `task: can not start from ${task.state}`)
      out.push({ type: 'task.started', version: task.revision, payload: { task: task.id } })
    }
    if (payload.action === 'verify') {
      need(task && task.state === 'review', 'activation: nothing to verify')
      need(!state.inFlight().some(a => a.action === 'verify' && a.task === task.id), 'activation: already being verified')
    }
    return out
  },

  'activation.lost'({ state, payload }) {
    const a = open(state, payload.activation)
    need(a.state === 'running', 'activation: already unknown')
    return [{ type: 'activation.lost', version: 1, payload: { activation: a.id, reason: text(payload.reason ?? 'no handle', 'reason') } }]
  },

  'activation.finish'({ state, payload }) {
    const a = open(state, payload.activation)
    need(OUTCOMES.includes(payload.outcome), `activation: unknown outcome: ${payload.outcome}`)
    const usage = payload.usage ?? null
    if (usage) for (const [key, v] of Object.entries(usage)) if (typeof v === 'number') number(v, `usage.${key}`, 0)
    const measured = weigh(usage)
    /** @type {import('./validate.mjs').Change[]} */
    const out = [{ type: 'activation.finished', version: 1, payload: {
      activation: a.id, outcome: payload.outcome, usage, measured: measured !== null, charged: measured ?? a.estimate } }]
    const task = a.task ? state.task(a.task) : null
    // A call that failed gives its task back; a quota or a vanished process is not the fault of the task.
    if (task && WORK.includes(a.action) && payload.outcome !== 'ok' && task.lease?.agent === a.agent && task.revision === a.revision) {
      const attempts = task.attempts + (payload.outcome === 'error' || payload.outcome === 'timeout' ? 1 : 0)
      out.push({ type: 'task.released', version: task.revision, payload: { task: task.id, attempts, state: attempts >= task.maxAttempts ? 'failed' : 'ready' } })
    }
    return out
  },
}
