// Is it worth handing work to sub-agents? An estimate in one unit, the cost of one model call, from what the tasks are:
// what delegating saves (waiting time, as the parent alone would spend it minus the longest batch of sub-agents) against
// what it costs (a planning call for the batch, and the contextualisation of every sub-agent). Not calibrated: the
// weights are parameters of the mission (`delegation.timeValue`, `delegation.setup`), and every decision is recorded with
// its numbers so that they can be compared with what happened.
import { compatible } from '../assign.mjs'

export const MAX_WORKERS = 4
export const DEFAULTS = { timeValue: 1, setup: 0.3, planning: 1 }

/** How long a task takes, in calls: harder tasks take longer. */
const duration = t => Math.max(1, Number(t.difficulty) || 1)

/** The shortest time to do these durations on `workers` in parallel, longest first. */
export function makespan(durations, workers) {
  const lanes = Array.from({ length: Math.max(1, workers) }, () => 0)
  for (const d of [...durations].sort((a, b) => b - a)) { const i = lanes.indexOf(Math.min(...lanes)); lanes[i] += d }
  return Math.max(...lanes)
}

/**
 * @param {any} view @param {any[]} tasks the ready tasks of model kind @param {{estimate: number}} params
 * @returns {{delegate: boolean, why: string, workers: number, gain: number, cost: number, direct: number, parallel: number}}
 */
export function benefit(view, tasks, params) {
  const o = { ...DEFAULTS, ...view.params.delegation }
  const independent = compatible(tasks)
  const workers = Math.max(1, Math.min(MAX_WORKERS, view.budget.maxConcurrent, independent.length))
  const direct = tasks.reduce((s, t) => s + duration(t), 0)
  const parallel = makespan(independent.map(duration), workers) + tasks.filter(t => !independent.includes(t)).reduce((s, t) => s + duration(t), 0)
  const gain = o.timeValue * Math.max(0, direct - parallel)
  const cost = o.planning + o.setup * workers
  const numbers = { direct, parallel, workers, gain: Number(gain.toFixed(2)), cost: Number(cost.toFixed(2)) }
  // Another pair of eyes can not be had from oneself: a task that needs an independent review is not done alone.
  if (tasks.some(t => t.critical || t.peerReview)) return { delegate: true, why: 'a task needs an independent review', ...numbers }
  if (view.params.delegation?.direct === false) return { delegate: true, why: 'delegation is forced', ...numbers }
  return gain > cost ? { delegate: true, why: `saves ${numbers.gain} for ${numbers.cost}`, ...numbers } : { delegate: false, why: `saves ${numbers.gain}, costs ${numbers.cost}`, ...numbers }
}
