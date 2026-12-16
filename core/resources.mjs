import { MODEL_KINDS } from './state.mjs'
// Budget (a soft limit for what a call really costs, a strict one for admission) and concurrency.

export const WEIGHTS = { input: 1, cacheRead: 0.1, cacheWrite: 1, output: 5 }
export const CLOSING_SHARE = 0.85
const CLOSING_ACTIONS = ['verify', 'consolidate']

/** Weighted tokens of a call, or null when the provider did not say. */
export function weigh(usage, weights = WEIGHTS) {
  if (!usage || typeof usage.input !== 'number' || typeof usage.output !== 'number') return null
  return Object.entries(weights).reduce((sum, [key, w]) => sum + w * (usage[key] ?? 0), 0)
}

/** Spent by finished calls, and still reserved by calls whose end is not known: tokens, and time of the tools. */
export function ledger(state) {
  let spent = 0
  let reserved = 0
  let toolMs = 0
  for (const a of state.activations) {
    if (a.state === 'running' || a.state === 'unknown') {
      reserved += a.estimate
      if (!MODEL_KINDS.includes(a.kind)) toolMs += a.estimateMs
    } else {
      spent += Number(a.charged)
      if (!MODEL_KINDS.includes(a.kind)) toolMs += Number(a.usage?.durationMs ?? a.estimateMs)
    }
  }
  return { spent, reserved, toolMs, limit: state.budget.tokens, started: state.activations.length, inFlight: state.inFlight().length }
}

/** The efforts of one access share its limits. */
export const accessOf = (state, name) => state.params.resources?.find(r => r.id === name)?.group ?? name
const sameAccess = (state, a, b) => accessOf(state, a) === accessOf(state, b)

/** Why this activation may not start, or null. Only calls to a model take model slots and tokens. */
export function refusal(state, { agent, action, kind, estimate, estimateMs, model }) {
  const { spent, reserved, toolMs, limit, started } = ledger(state)
  const { maxActivations, maxConcurrent, maxTools = 8, toolMs: toolLimit } = state.budget
  if (started >= maxActivations) return 'activations: limit reached'
  // Calls to a model can be capped apart: a test or a script is an activation too, and is not one of them.
  if (MODEL_KINDS.includes(kind) && state.budget.maxModelCalls !== undefined && state.activations.filter(a => MODEL_KINDS.includes(a.kind)).length >= state.budget.maxModelCalls) return 'activations: model calls limit reached'
  if (!MODEL_KINDS.includes(kind)) {
    if (kind !== 'human' && state.inFlight().filter(a => !MODEL_KINDS.includes(a.kind) && a.kind !== 'human').length >= maxTools) return 'tools: all slots busy'
    if (toolLimit !== undefined && toolMs + estimateMs > toolLimit) return 'budget: tool time exceeded'
    return null
  }
  const calls = state.modelCalls()
  if (calls.length >= maxConcurrent) return 'slots: all busy'
  if (calls.some(a => a.agent === agent)) return 'slots: this agent already has an activation in flight'
  const resource = state.params.resources?.find(r => r.id === model)
  if (resource?.maxParallel && calls.filter(a => sameAccess(state, a.model, model)).length >= resource.maxParallel) return 'slots: this resource is full'
  if (spent + reserved + estimate > limit) return 'budget: exceeded'
  if (spent + reserved >= CLOSING_SHARE * limit && !CLOSING_ACTIONS.includes(action)) return 'budget: only verification and closing from 85 %'
  return null
}
