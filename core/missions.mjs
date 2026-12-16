// Objective, criteria, budget, and the end of a mission: proven criteria, never silence.
import { MODES } from '../strategies/rules.mjs'
import { need, text, list, int, number, id } from './validate.mjs'

export const STATUSES = ['SUCCESS', 'PARTIAL', 'BLOCKED', 'BUDGET_EXHAUSTED', 'CANCELLED', 'FAILED']

const budget = b => ({
  tokens: number(b?.tokens, 'budget.tokens', 1),
  maxActivations: int(b?.maxActivations, 'budget.maxActivations', 1),
  maxConcurrent: int(b?.maxConcurrent, 'budget.maxConcurrent', 1),
})

/** A criterion is met when a task covers it and every task that covers it is done. */
export function met(state, criterion) {
  const tasks = state.tasks.filter(t => t.criteria.includes(criterion) && t.state !== 'cancelled')
  return tasks.length > 0 && tasks.every(t => t.state === 'done')
}
export const unmet = state => state.criteria.filter(c => c.required && !met(state, c.id)).map(c => c.id)

export const missionCommands = {
  'mission.create'({ state, payload, author, mission }) {
    need(!state, 'mission: already exists')
    need(author === 'user', 'mission: the goal comes from the user')
    id(mission, 'mission')
    need(MODES.includes(payload.mode), `mission: unknown mode: ${payload.mode}`)
    need(Array.isArray(payload.criteria) && payload.criteria.length > 0, 'mission: at least one criterion')
    const criteria = payload.criteria.map(c => ({ id: id(c?.id, 'criterion'), required: c.required !== false }))
    need(new Set(criteria.map(c => c.id)).size === criteria.length, 'mission: duplicate criterion')
    need(criteria.some(c => c.required), 'mission: at least one required criterion')
    list(payload.params?.requiredRights, 'requiredRights')
    return [{ type: 'mission.created', version: 1, mode: payload.mode, payload: {
      objective: text(payload.objective, 'objective'), criteria, budget: budget(payload.budget),
      params: payload.params ?? {}, seed: int(payload.seed ?? 0, 'seed', 0) } }]
  },

  'budget.raise'({ state, payload, author }) {
    need(author === 'user', 'budget: only the user changes it')
    return [{ type: 'budget.raised', version: 1, payload: { budget: budget({ ...state.budget, ...payload.budget }) } }]
  },

  'mission.close'({ state, payload, author }) {
    const { status } = payload
    need(STATUSES.includes(status), `mission: unknown status: ${status}`)
    if (status === 'CANCELLED') need(author === 'user', 'mission: only the user cancels')
    else {
      need(author === 'engine', 'mission: the engine closes on the evidence')
      need(!state.inFlight().length, 'mission: activations have not ended')
    }
    if (status === 'SUCCESS') need(!unmet(state).length, `mission: criteria not met: ${unmet(state).join(', ')}`)
    return [{ type: 'mission.closed', version: 1, payload: { status, unmet: unmet(state) } }]
  },
}
