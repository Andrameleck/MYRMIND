// Objective, criteria, budget, and the end of a mission: proven criteria, never silence.
import { MODES } from '../strategies/rules.mjs'
import { resource } from './router.mjs'
import { expand } from './registry.mjs'
import { ROUTING } from './routing.mjs'
import { POLICIES as SESSIONS } from './sessions.mjs'
import { promotions } from './knowledge.mjs'
import { checkAdaptive } from './adaptive.mjs'
import { need, text, list, int, number, id } from './validate.mjs'

export const STATUSES = ['SUCCESS', 'PARTIAL', 'BLOCKED', 'BUDGET_EXHAUSTED', 'CANCELLED', 'FAILED']
/** Why a mission was closed, when the status alone does not say: no action was admissible any more (structural). */
export const CAUSES = ['structural']
/** Why a mission is left open (not closed). */
export const CAUSES_SUSPENDED = ['inactivity']

const budget = b => ({
  tokens: number(b?.tokens, 'budget.tokens', 1),
  maxActivations: int(b?.maxActivations, 'budget.maxActivations', 1),
  maxConcurrent: int(b?.maxConcurrent, 'budget.maxConcurrent', 1),
  ...(b.maxModelCalls === undefined ? {} : { maxModelCalls: int(b.maxModelCalls, 'budget.maxModelCalls', 1) }),
  // Tools and scripts: how many at once, and how long in all.
  ...(b.maxTools === undefined ? {} : { maxTools: int(b.maxTools, 'budget.maxTools', 1) }),
  ...(b.toolMs === undefined ? {} : { toolMs: int(b.toolMs, 'budget.toolMs', 1) }),
})

/** A criterion is met when a task covers it and every task that covers it is done. */
export function met(state, criterion) {
  const tasks = state.tasks.filter(t => t.criteria.includes(criterion) && t.state !== 'cancelled')
  return tasks.length > 0 && tasks.every(t => t.state === 'done')
}
/** Mandatory checks that failed, could not be run, or never were: the objective may look met, the mission is not a success (it stays unverified or blocked). */
export const failedMandatory = state => state.tasks.filter(t => t.requirements?.mandatory === true && t.state !== 'done').map(t => t.id)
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
    // The registry is unfolded once, into the configurations the router chooses from; both are journalled.
    need(!(payload.params?.registry && payload.params?.resources), 'mission: a registry or a list of resources, not both')
    const params = payload.params?.registry ? { ...payload.params, resources: expand(payload.params.registry) } : payload.params ?? {}
    params.resources?.forEach(resource)
    for (const [kind, w] of Object.entries(params.weights ?? {})) number(w, `weights.${kind}`, 0)
    need(ROUTING.includes(payload.params?.routing?.policy ?? 'first'), `routing: one of ${ROUTING.join(', ')}`)
    checkAdaptive(payload.params?.adaptive)
    need(SESSIONS.includes(payload.params?.sessions ?? 'stateless'), `sessions: one of ${SESSIONS.join(', ')}`)
    return [{ type: 'mission.created', version: 1, mode: payload.mode, payload: {
      objective: text(payload.objective, 'objective'), criteria, budget: budget(payload.budget),
      params, seed: int(payload.seed ?? 0, 'seed', 0) } }]
  },

  'budget.raise'({ state, payload, author }) {
    need(author === 'user', 'budget: only the user changes it')
    return [{ type: 'budget.raised', version: 1, payload: { budget: budget({ ...state.budget, ...payload.budget }) } }]
  },

  /** The engine leaves a mission open on purpose (nobody acted for as long as its policy was ready to wait) and keeps why. It changes no state: the journal event is the one that already records a decision about the plan, so that a version that does not know this command still reads the journal. */
  'mission.suspend'({ state, payload, author }) {
    need(author === 'engine', 'mission: the engine suspends on the evidence')
    need(!state.status, 'mission: it is closed')
    need(CAUSES_SUSPENDED.includes(payload.cause), `mission: unknown cause: ${payload.cause}`)
    const num = (v, what) => { need(Number.isFinite(v) && v >= 0, `mission: ${what} is a number`); return v }
    const epochs = num(payload.epochs, 'epochs'), elapsedMs = num(payload.elapsedMs, 'elapsedMs'), residualRisk = num(payload.residualRisk, 'residualRisk')
    return [{ type: 'plan.noted', version: 1, payload: { kind: 'suspended', task: null, cause: payload.cause, epochs, elapsedMs, residualRisk,
      reason: `no agent acted for ${epochs} epochs (${Math.round(elapsedMs / 1000)} s). Under the model of the draws, the probability of observing this succession of epochs without any activation is ${(residualRisk * 100).toFixed(2)} %. It is not the probability that an agent acts later, nor that the mission succeeds. The mission is left open and can be resumed` } }]
  },

  'mission.close'({ state, payload, author, db, mission }) {
    const { status, cause } = payload
    need(cause === undefined || CAUSES.includes(cause), `mission: unknown cause: ${cause}`)
    need(STATUSES.includes(status), `mission: unknown status: ${status}`)
    if (status === 'CANCELLED') need(author === 'user', 'mission: only the user cancels')
    else {
      need(author === 'engine', 'mission: the engine closes on the evidence')
      need(!state.inFlight().length, 'mission: activations have not ended')
    }
    if (status === 'SUCCESS') need(!state.batches.some(b => b.state === 'open'), 'mission: a batch is not integrated')
    if (status === 'SUCCESS') need(!state.tasks.some(t => ['ready', 'leased', 'running', 'review', 'waiting'].includes(t.state)), 'mission: tasks are still open')
    if (status === 'SUCCESS') need(!unmet(state).length, `mission: criteria not met: ${unmet(state).join(', ')}`)
    if (status === 'SUCCESS') need(!failedMandatory(state).length, `mission: a mandatory check is not satisfied (failed, impossible to run or not run): ${failedMandatory(state).join(', ')}`)
    return [...promotions(db, mission), { type: 'mission.closed', version: 1, payload: { status, unmet: unmet(state), ...cause ? { cause } : {} } }]
  },
}
