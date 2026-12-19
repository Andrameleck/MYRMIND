// What stands behind a task, read from the journal (issue #9). There is NO ladder: these are independent dimensions, each with its own status, and none implies another.
//   declared      what the author said: a delivery exists. A statement, not a proof
//   technical     a non-trivial check run by the engine and its result (the facts: command, pass, who chose the command). A command the person chose is still a technical
//                 check: its origin is recorded, it is NOT an evaluation of the requirements
//   review        an independent review by another agent. A judgement, not a deterministic check
//   requirements  an evaluation of the task against requirements held OUTSIDE the author's reach. The journal has no such result today: always `not-evaluated`. The
//                 field exists so a future source (an `evaluation` event carrying task, revision, pass, evaluator) can fill it; nothing is invented here
//   human         the person accepted or refused the delivery themselves. Its absence is a task still waiting, not a failure; it does not imply any check
// A status is `passed`, `failed` or `not-evaluated` (never observed: unknown, not zero). `noEvidence` (see `summarise`) means NOTHING evaluated; `noPassingEvidence` only that nothing passed (a failed check is an observation, not an absence).
// Evidence belongs to a revision. Only the task's CURRENT revision, still not overtaken by later changes, is applicable; the rest is history and is never counted as current.
// Computed from the journal, never written.

export const DIMENSIONS = ['technical', 'review', 'requirements', 'human']
export const STATUSES = ['passed', 'failed', 'not-evaluated']

const status = (pass, seen) => !seen ? 'not-evaluated' : pass ? 'passed' : 'failed'

/** @param {any[]} checks the checks recorded on ONE revision */
function technical(checks) {
  const real = checks.filter(c => !c.trivial)
  const failed = real.some(c => !c.pass)
  const sources = [...new Set(real.map(c => c.source ?? 'unknown'))].sort()
  return { status: status(!failed, real.length > 0), checks: real.length, trivial: checks.length - real.length, commandChosenBy: sources, reachesRequirements: false }
}

function dimensions(r) {
  return {
    declared: { delivered: Boolean(r.delivered), author: r.delivered?.author ?? null },
    technical: technical(r.checks),
    review: { status: r.review ? status(r.review.pass, true) : 'not-evaluated', reviewer: r.review?.reviewer ?? null },
    requirements: { status: 'not-evaluated', evaluator: null },
    human: { status: r.human ? status(r.human.pass, true) : 'not-evaluated' },
  }
}

/**
 * The evidence of each task, by revision. @param {{type: string, payload: any}[]} events
 * @returns {Map<string, {task: string, revision: number, applicable: boolean, obsolete: boolean, closedBy: string|null, current: any, history: any[]}>}
 */
export function valueOfTasks(events) {
  const tasks = new Map()
  const get = id => { if (!tasks.has(id)) tasks.set(id, { revision: 1, revisions: new Map(), archive: [], closedBy: null }); return tasks.get(id) }
  const at = (t, n) => { if (!t.revisions.has(n)) t.revisions.set(n, { delivered: null, checks: [], review: null, human: null, overtaken: false }); return t.revisions.get(n) }
  for (const { type, payload: p } of events) {
    if (!p?.task) continue
    const t = get(p.task)
    if (type === 'task.delivered') {
      // A new delivery is a new artifact: what was shown about the previous one is archived (history, never applicable again), not carried over.
      const before = at(t, t.revision)
      if (before.delivered) { t.archive.push({ revision: t.revision, rec: before, superseded: true }); t.revisions.delete(t.revision) }
      at(t, t.revision).delivered = { author: p.agent ?? null }
      t.closedBy = null
    }
    else if (type === 'task.overtaken') at(t, t.revision).overtaken = true
    else if (type === 'check.recorded') at(t, p.revision ?? t.revision).checks.push(p)
    else if (type === 'task.accepted') {
      const n = p.proof?.revision ?? t.revision
      if (p.proof?.method === 'user') at(t, n).human = { pass: true }
      else if (p.proof?.method === 'independent_review') at(t, n).review = { pass: true, reviewer: p.proof.reviewer ?? null }
      t.closedBy = String(p.proof?.method ?? 'unknown')
    } else if (type === 'task.refused') {
      const n = Number(p.revision) - 1 // `revision` is the NEW revision: the refused one is the one before
      if (p.method === 'user') at(t, n).human = { pass: false }
      else if (p.method === 'independent_review') at(t, n).review = { pass: false, reviewer: p.reviewer ?? null }
      t.revision = Number(p.revision)
      t.closedBy = null
    } else if (type === 'task.reopened') { t.revision = Number(p.revision); t.closedBy = null }
  }
  const out = new Map()
  for (const [task, t] of tasks) {
    if (![...t.revisions.values()].some(r => r.delivered || r.checks.length || r.review || r.human)) continue
    const now = at(t, t.revision)
    out.set(task, { task, revision: t.revision, closedBy: t.closedBy, applicable: !now.overtaken, obsolete: now.overtaken, current: dimensions(now),
      history: [...[...t.revisions].filter(([n]) => n !== t.revision).map(([n, r]) => ({ revision: n, rec: r, superseded: false })), ...t.archive]
        .sort((a, b) => a.revision - b.revision).map(({ revision, rec, superseded }) => ({ revision, superseded, applicable: false, ...dimensions(rec) })) })
  }
  return out
}

/**
 * Counts per dimension over the tasks that have evidence. The sets OVERLAP (a task can pass several dimensions): they are not a partition and must never be added.
 * `obsolete`: the evidence is of the current revision but later changes overtook it. `historicalPassed` / `historicalFailed`: an earlier revision or delivery had passed / failed (failures are kept too).
 * `noEvidence`, `negativeEvidence`, `positiveEvidence`, `noPassingEvidence`: see below; none implies another.
 */
export function summarise(events) {
  const tasks = [...valueOfTasks(events).values()]
  const count = dim => {
    const of = t => t.current[dim].status
    const live = t => t.applicable
    return { passed: tasks.filter(t => live(t) && of(t) === 'passed').length, failed: tasks.filter(t => live(t) && of(t) === 'failed').length,
      notEvaluated: tasks.filter(t => of(t) === 'not-evaluated').length,
      obsolete: tasks.filter(t => t.obsolete && of(t) !== 'not-evaluated').length,
      historicalPassed: tasks.filter(t => t.history.some(h => h[dim].status === 'passed')).length,
      historicalFailed: tasks.filter(t => t.history.some(h => h[dim].status === 'failed')).length }
  }
  const now = (t, status) => t.applicable && DIMENSIONS.some(d => t.current[d].status === status)
  return { tasks: tasks.length, delivered: tasks.filter(t => t.current.declared.delivered || t.history.some(h => h.declared.delivered)).length,
    closed: tasks.filter(t => t.closedBy !== null).length, overlapping: true,
    // Three different things, none implying another: nothing was evaluated at all; something failed (a failed check IS a verified observation); something passed.
    // `noPassingEvidence` is only the absence of a success: it is not the absence of proof.
    noEvidence: tasks.filter(t => DIMENSIONS.every(d => t.current[d].status === 'not-evaluated')).length,
    negativeEvidence: tasks.filter(t => now(t, 'failed')).length, positiveEvidence: tasks.filter(t => now(t, 'passed')).length,
    noPassingEvidence: tasks.filter(t => !now(t, 'passed')).length,
    dimensions: Object.fromEntries(DIMENSIONS.map(d => [d, count(d)])) }
}
