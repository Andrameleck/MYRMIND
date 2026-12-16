// Budget (a soft limit for what a call really costs, a strict one for admission) and concurrency.

export const WEIGHTS = { input: 1, cacheRead: 0.1, cacheWrite: 1, output: 5 }
export const CLOSING_SHARE = 0.85
const CLOSING_ACTIONS = ['verify', 'consolidate']

/** Weighted tokens of a call, or null when the provider did not say. */
export function weigh(usage, weights = WEIGHTS) {
  if (!usage || typeof usage.input !== 'number' || typeof usage.output !== 'number') return null
  return Object.entries(weights).reduce((sum, [key, w]) => sum + w * (usage[key] ?? 0), 0)
}

/** Spent by finished calls, and still reserved by calls whose end is not known. */
export function ledger(state) {
  let spent = 0
  let reserved = 0
  for (const a of state.activations) {
    if (a.state === 'running' || a.state === 'unknown') reserved += a.estimate
    else spent += Number(a.charged)
  }
  return { spent, reserved, limit: state.budget.tokens, started: state.activations.length, inFlight: state.inFlight().length }
}

/** Why this activation may not start, or null. */
export function refusal(state, { agent, action, estimate }) {
  const { spent, reserved, limit, started, inFlight } = ledger(state)
  const { maxActivations, maxConcurrent } = state.budget
  if (started >= maxActivations) return 'activations: limit reached'
  if (inFlight >= maxConcurrent) return 'slots: all busy'
  if (state.inFlight().some(a => a.agent === agent)) return 'slots: this agent already has an activation in flight'
  if (spent + reserved + estimate > limit) return 'budget: exceeded'
  if (spent + reserved >= CLOSING_SHARE * limit && !CLOSING_ACTIONS.includes(action)) return 'budget: only verification and closing from 85 %'
  return null
}
