// The choice of one agent, from what it perceives: receptivity to a class of need (response thresholds), utility of
// each eligible action, softmax draw with rest as a candidate. Nothing here chooses for another agent.
import { draw } from '../../core/util.mjs'

export const EXPONENT = 2
export const receptivity = (stimulus, threshold) => stimulus ** EXPONENT / (stimulus ** EXPONENT + threshold ** EXPONENT)
const stimulusOf = p => Math.max(p.urgency, p.opportunity, p.exploration, p.uncertainty, p.error, p.maintenance)
export const BETA = 0.5
export const ALPHA = 0.4
export const MU = 0.2
export const XI = 0.1

export function utility(profile, c) {
  const signals = Object.entries(profile.weights).reduce((sum, [k, w]) => sum + w * (c.signals[k] ?? 0), 0)
  return signals + BETA * c.fit - ALPHA * c.cost - MU * c.risk + XI * c.novelty
}

/**
 * @param {{id: string, profile: any}} agent
 * @param {{class: string, action: string, key: string, signals: any, fit: number, cost: number, risk: number, novelty: number}[]} candidates
 * @returns {any} the chosen candidate, or null to rest
 */
export function choose(agent, candidates, seed, epoch) {
  const { profile } = agent
  const stimulus = new Map()
  for (const c of candidates) stimulus.set(c.class, Math.max(stimulus.get(c.class) ?? 0, stimulusOf(c.signals)))
  const open = candidates.filter(c => draw(seed, 'receptive', agent.id, epoch, c.class) < receptivity(stimulus.get(c.class) ?? 0, profile.thresholds[c.class]))
  if (!open.length) return null
  const scored = [...open.map(c => ({ c, u: utility(profile, c) })), { c: null, u: 0 }]
  const top = Math.max(...scored.map(s => s.u))
  const weights = scored.map(s => Math.exp((s.u - top) / profile.temperature))
  let ticket = draw(seed, 'choice', agent.id, epoch) * weights.reduce((a, b) => a + b, 0)
  for (let i = 0; i < scored.length; i++) { ticket -= weights[i]; if (ticket < 0) return scored[i].c }
  return null
}

/**
 * The probability that this agent, in one epoch, ends by taking an action rather than resting. It is derived from the same
 * quantities as `choose` (receptivity per class, utility of each open candidate, rest as a candidate of utility 0) and decides nothing:
 * the draws of `choose` are independent between classes (one draw per agent, epoch and class), so the open set is a product of
 * Bernoulli events, and the softmax then picks among the open candidates and rest. Receptivity alone is NOT this probability:
 * rest keeps its weight among the open candidates.
 * @returns {number}
 */
export function activationProbability(agent, candidates) {
  const { profile } = agent
  const stimulus = new Map()
  for (const c of candidates) stimulus.set(c.class, Math.max(stimulus.get(c.class) ?? 0, stimulusOf(c.signals)))
  const classes = [...stimulus.keys()]
  let probability = 0
  for (let mask = 1; mask < 1 << classes.length; mask++) {
    let weight = 1
    classes.forEach((cls, i) => { const r = receptivity(stimulus.get(cls), profile.thresholds[cls]); weight *= mask & 1 << i ? r : 1 - r })
    if (!weight) continue
    const open = candidates.filter(c => mask & 1 << classes.indexOf(c.class))
    const scored = [...open.map(c => utility(profile, c)), 0]
    const top = Math.max(...scored)
    const weights = scored.map(u => Math.exp((u - top) / profile.temperature))
    probability += weight * (1 - /** @type {number} */ (weights.at(-1)) / weights.reduce((a, b) => a + b, 0))
  }
  return probability
}
