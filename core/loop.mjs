// The generic loop of produce, check, repair: what the engine can decide from what its own checks measured, without asking a model.
// Nothing here knows an organisation: a strategy asks `next` for a task and applies the decision through the command `loop.decide`.
// Every decision has a KIND, a reason and a certainty, and is journaled; a stop is explicit (never a silence), and an origin that is not
// established is said unknown. The inputs are the journal's `check.recorded` events and the budget: a mission resumed after an interruption
// decides exactly as the one that was never interrupted.

import { ledger } from './resources.mjs'
import { MODEL_KINDS } from './state.mjs'

/**
 * What kind of proof stands behind an acceptance. The engine cannot know what a command covers; it can only say who stood behind the command.
 *   internal-check     the command was proposed by the author of the work (or its source is not recorded): the work passed its own author's check
 *   independent-check  the command was chosen by the person, not by the author. This says nothing of WHO WROTE what the command runs (the author may have written the
 *                      tests it executes) nor of what it covers: it is the proof of a command not picked by the author, not of independent content or complete requirements
 *   user               a person accepted it themselves (never decided by the loop: it is the proof of a `task.verdict` by the user)
 * None of them says the user's requirements are all met: `satisfied` means "the check passed", and `proof` says whose check it was.
 */
export const PROOFS = ['internal-check', 'independent-check', 'user']
const STRENGTH = { 'internal-check': 0, 'independent-check': 1, user: 2 }
/** The proof a passed check stands for. A source not recorded (a journal before 0.5.0) counts as the author's own, the weakest. @param {{source?: string|null}} check */
/**
 * The proof level the journal supports for the acceptance of a revision, computed from `check.recorded` and never taken from what a caller declares: the checks of THIS
 * revision that passed and are not trivial, the weakest of them; null when none is admissible (the level stays unknown). `user` is never produced here.
 * @param {{revision: number, pass: boolean, trivial: boolean, source?: string|null}[]} checks @param {number} revision
 */
export const proofFromJournal = (checks, revision) => weakestProof(checks.filter(c => c.revision === revision && c.pass && !c.trivial))

export const proofOfCheck = check => check?.source === 'person' ? 'independent-check' : 'internal-check'
/** The weakest proof among the checks that passed on a revision: the acceptance is only as strong as that. @param {{pass: boolean, source?: string|null}[]} passed */
export const weakestProof = passed => passed.map(proofOfCheck).sort((a, b) => STRENGTH[a] - STRENGTH[b])[0] ?? null

export const KINDS = ['product', 'satisfied', 'budget', 'no-progress', 'repeated-error', 'environment', 'permission', 'human', 'unknown']
/** Starting values; a mission may override them (`params.loop`). They bound the loop, they are not goals. */
export const LIMITS = { maxRepairs: 4, repeatLimit: 3, stagnationLimit: 2, regressionLimit: 2, unknownRepairs: 2, budgetMargin: 1.5 }

/** @typedef {{revision: number, pass: boolean, command: string, trivial: boolean, origin: string|null, certainty: string|null, signature: string|null, source?: string|null, measure: {pass: number, fail: number}|null, code: number|null, seq: number}} Check */
/** @typedef {{action: 'accept'|'repair'|'stop', kind: string, reason: string, certainty: 'established'|'uncertain', repairs: number, regressed: boolean, changeApproach: boolean, origin: string|null, signature: string|null, diagnosisCertainty: string|null, proof: string|null}} Decision */

const rows = (db, mission, type, task) => db.prepare('SELECT seq, payload FROM events WHERE mission = ? AND type = ? ORDER BY seq').all(mission, type)
  .map(r => ({ seq: Number(r.seq), ...JSON.parse(String(r.payload)) })).filter(p => p.task === task)

/** The checks the engine ran for a task, oldest first. @returns {Check[]} */
export const checkHistory = (db, mission, task) => rows(db, mission, 'check.recorded', task)
/** What the loop already decided for a task. */
export const decisions = (db, mission, task) => rows(db, mission, 'loop.decided', task)

const better = (a, b) => a.fail < b.fail || (a.fail === b.fail && a.pass > b.pass)
const worse = (a, b) => a.fail > b.fail || (a.fail === b.fail && a.pass < b.pass)

/** The decision, from the checks (non-trivial only, oldest first) and the budget. Pure. @param {{checks: Check[], budget?: any, limits?: Partial<typeof LIMITS>}} o @returns {Decision} */
export function decide({ checks, budget = {}, limits = {} }) {
  const L = { ...LIMITS, ...limits }
  const last = checks.at(-1)
  /** @type {{repairs: number, regressed: boolean, changeApproach: boolean, origin: string|null, signature: string|null, diagnosisCertainty: string|null, proof: string|null}} */
  const base = { repairs: 0, regressed: false, changeApproach: false, origin: last?.origin ?? null, signature: last?.signature ?? null, diagnosisCertainty: last?.certainty ?? null, proof: null }
  /** @param {string} kind @param {string} reason @param {'established'|'uncertain'} [certainty] @returns {Decision} */
  const stop = (kind, reason, certainty = 'established') => ({ ...base, action: 'stop', kind, reason, certainty })
  if (!last) return stop('human', 'no check the engine could run shows anything about this delivery: only a person can judge it')
  const repairs = checks.slice(0, -1).filter(c => !c.pass).length
  base.repairs = repairs
  /** @type {(d: Decision) => Decision} */
  const as = d => d
  if (last.pass) return as({ ...base, proof: weakestProof(checks.filter(c => c.revision === last.revision && c.pass)), action: 'accept', kind: 'satisfied', reason: repairs ? `the check \`${last.command}\` passed after ${repairs} repair(s)` : `the check \`${last.command}\` passed at the first delivery`, certainty: 'established' })
  if (last.origin === 'environment') return stop('environment', `the failure carries a known sign of the execution environment (${last.origin}); repairing the product would not change it`)
  if (last.origin === 'permission') return stop('permission', 'an operation was refused for lack of permission; the loop does not widen permissions')
  const remaining = Number(budget.limit ?? Infinity) - Number(budget.spent ?? 0) - Number(budget.reserved ?? 0)
  const perCall = Number(budget.calls) > 0 ? Number(budget.spent ?? 0) / Number(budget.calls) : 0
  if (Number.isFinite(remaining) && remaining < perCall * L.budgetMargin) return stop('budget', `${Math.max(0, Math.round(remaining))} left against about ${Math.round(perCall * L.budgetMargin)} for one more attempt`)
  if (Number(budget.maxModelCalls) > 0 && Number(budget.calls ?? 0) >= Number(budget.maxModelCalls)) return stop('budget', 'no model call left in the budget')
  // the same failure again, after repairs that were told about it
  let same = 0
  for (let i = checks.length - 1; i >= 0 && !checks[i].pass && last.signature && checks[i].signature === last.signature; i--) same++
  if (same >= L.repeatLimit) return stop('repeated-error', `the same failure (${last.signature}) came back ${same} times in a row`)
  // measured progress: counts of passing and failing tests, when the output gives them
  const failed = checks.filter(c => !c.pass)
  const measured = failed.filter(c => c.measure)
  let regressions = 0, stagnant = 0
  if (measured.at(-1) === last) {
    for (let i = measured.length - 1; i > 0; i--) { if (worse(measured[i].measure, measured[i - 1].measure)) regressions++; else break }
    for (let i = measured.length - 1; i > 0; i--) { if (!better(measured[i].measure, measured[i - 1].measure)) stagnant++; else break }
  }
  const regressed = regressions > 0
  if (regressions >= L.regressionLimit) return stop('no-progress', `${regressions} repairs in a row made the results worse`)
  if (stagnant >= L.stagnationLimit) return stop('no-progress', `${stagnant} repairs in a row did not improve the results (${last.measure ? `${last.measure.pass} passing, ${last.measure.fail} failing` : 'no change'})`)
  if (repairs >= L.maxRepairs) return stop('no-progress', `${repairs} repairs made and the check still fails`)
  const unknown = !last.origin || last.origin === 'unknown' || last.origin === 'timeout'
  if (unknown && failed.filter(c => !c.origin || c.origin === 'unknown' || c.origin === 'timeout').length > L.unknownRepairs) return stop('unknown', `the origin of the failure is not established after ${repairs} repair(s): neither the product nor the environment can be blamed`, 'uncertain')
  return as({ ...base, action: 'repair', kind: unknown ? 'unknown' : 'product', reason: unknown ? 'the check failed and where the fault lies is not established' : 'the check failed on the product', certainty: unknown ? 'uncertain' : 'established', regressed, changeApproach: same >= 2 })
}

/** What an agent that must repair is told: attempts, what each one measured, and what must change. Compact: the history is summarised, not replayed. */
export function brief(checks, decision, limits = {}) {
  const L = { ...LIMITS, ...limits }
  const lines = checks.slice(-6).map(c => `- revision ${c.revision}: ${c.pass ? 'passed' : 'FAILED'}${c.measure ? ` (${c.measure.pass} passing, ${c.measure.fail} failing)` : ''}${c.signature && !c.pass ? `, failure ${c.signature}` : ''}${c.origin && !c.pass ? `, origin ${c.origin === 'unknown' ? 'NOT established' : c.origin}` : ''}`)
  return [`Repair ${decision.repairs + 1} of at most ${L.maxRepairs}. What the engine's checks found so far:`, ...lines,
    decision.regressed ? 'Your last change made the results WORSE than before it: find what it broke before adding anything.' : '',
    decision.changeApproach ? 'The same failure came back after a repair that knew about it: do not repeat that approach.' : '',
    decision.origin === 'unknown' ? 'Where the fault lies (the product or the environment) is NOT established: do not assume either.' : ''].filter(Boolean).join('\n')
}

/** The budget as the loop reads it: tokens spent and reserved, and model calls made. */
export function budgetOf(view) {
  const l = ledger(view)
  return { limit: l.limit, spent: l.spent, reserved: l.reserved, calls: view.activations.filter(a => MODEL_KINDS.includes(a.kind) && !['running', 'unknown'].includes(a.state)).length, maxModelCalls: view.budget.maxModelCalls }
}

/** What the loop has to decide now for a task, or null when it already did (a decision is made once per checked revision, so that a restart decides nothing twice).
 *  @param {any} db @param {string} mission @param {{id: string, revision: number}} task @param {any} view */
export function next(db, mission, task, view) {
  const checks = checkHistory(db, mission, task.id).filter(c => !c.trivial)
  const revision = checks.at(-1)?.revision ?? task.revision
  if (decisions(db, mission, task.id).some(d => d.revision === revision)) return null
  const limits = view.params?.loop ?? {}
  const decision = decide({ checks, budget: budgetOf(view), limits })
  return { revision, decision, brief: decision.action === 'repair' ? brief(checks, decision, limits) : '' }
}
