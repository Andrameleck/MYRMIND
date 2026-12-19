// What an accepted task is WORTH, in terms of what stands behind it, read from the journal. "Accepted" is not one thing: a task can be accepted on its own
// author's word, on a check its author proposed, on a check the person chose, or by the person. A report that divides a cost by "accepted tasks" mixes them.
//
// Levels, from the weakest (each says what was SHOWN, none says the requirements are all met):
//   none      nothing recorded beyond the author's own word, or the proof is not admissible (self verdict, trivial check, a check of another revision)
//   internal  the system checked it: a non-trivial check of the engine passed on the accepted revision (the command was proposed by the author, or its source is unknown),
//             or an independent review by another agent passed
//   external  a non-trivial check of the engine passed whose command was CHOSEN BY THE PERSON (not by the author). It does not say who wrote what it runs, nor what it covers
//   human     the person accepted it themselves. Nothing but a person's own decision gives it; its absence is not a failure, only a task still waiting for a person
// The level of a task is the highest one reached; the lower ones are implied. Computed from `task.accepted` and `check.recorded`, never written.
import { proofFromJournal } from './loop.mjs'

export const LEVELS = ['none', 'internal', 'external', 'human']
const rank = level => LEVELS.indexOf(level)

/**
 * The value level of each accepted task. @param {{type: string, payload: any}[]} events
 * @returns {Map<string, {level: string, method: string, revision: number, independentReview: boolean}>}
 */
export function valueOfTasks(events) {
  const out = new Map()
  events.forEach((e, i) => {
    if (e.type !== 'task.accepted') return
    const { task, proof } = e.payload
    const revision = proof?.revision
    const checks = events.slice(0, i).filter(x => x.type === 'check.recorded' && x.payload.task === task).map(x => x.payload)
    const fromChecks = proofFromJournal(checks, revision)
    /** @type {string} */
    let level = 'none'
    if (fromChecks === 'internal-check' || proof?.method === 'independent_review') level = 'internal'
    if (fromChecks === 'independent-check') level = 'external'
    if (proof?.method === 'user') level = 'human'
    out.set(task, { level, method: String(proof?.method ?? 'unknown'), revision: Number(revision ?? 0), independentReview: proof?.method === 'independent_review' })
  })
  return out
}

/** How many accepted tasks reached each level, and how many reached AT LEAST each (a task at `human` counts for the levels below it). */
export function summarise(events) {
  const tasks = valueOfTasks(events)
  const levels = [...tasks.values()].map(t => t.level)
  const byLevel = Object.fromEntries(LEVELS.map(l => [l, levels.filter(x => x === l).length]))
  const atLeast = Object.fromEntries(LEVELS.map(l => [l, levels.filter(x => rank(x) >= rank(l)).length]))
  return { accepted: levels.length, byLevel, atLeast }
}
