// The engine side of the colony: how many agents are awake, never what they do (HIVE p.11).
import { ledger } from '../../core/resources.mjs'
import { overlap } from '../../core/tasks.mjs'

export const MAX_AGENTS = 8
export const GROW_AFTER = 2
export const SHRINK_AFTER = 3

/** Independent actions available now: ready tasks with disjoint files, pending checks, work in flight. */
export function workSlots(view) {
  const chosen = []
  for (const t of view.tasks) if (t.state === 'ready' && !chosen.some(o => overlap(o.writeSet, t.writeSet))) chosen.push(t)
  return chosen.length + view.tasks.filter(t => t.state === 'review').length + view.modelCalls().length
}

/** N* = min(Nmax, budget slots, work slots); two when a delivery needs another pair of eyes. */
export function target(view, estimate) {
  const { spent, reserved, limit } = ledger(view)
  const budgetSlots = Math.floor(Math.max(0, limit - spent - reserved) / estimate) + view.modelCalls().length
  const eyes = view.tasks.some(t => t.state === 'review' && (t.critical || t.peerReview)) ? 2 : 0
  return Math.min(MAX_AGENTS, view.budget.maxConcurrent, budgetSlots, Math.max(eyes, workSlots(view)))
}

/** Hysteresis: grow after two evaluations above, shrink after three below, one agent at a time. */
export function evaluate(previous, wanted, awake) {
  const above = wanted > awake ? (previous?.above ?? 0) + 1 : 0
  const below = wanted < awake ? (previous?.below ?? 0) + 1 : 0
  if (above >= GROW_AFTER) return { change: 1, above: 0, below: 0 }
  if (below >= SHRINK_AFTER) return { change: -1, above: 0, below: 0 }
  return { change: 0, above, below }
}
