// The four modes. Delegation, team and hive have their own strategy; solo is one agent and needs nothing beyond the
// shared assignment. The same code runs in the simulator and on real accesses.
import { hive } from './hive/index.mjs'
import { team } from './team/index.mjs'
import { delegation } from './delegation/index.mjs'
import { assign, create, free, byTool } from './assign.mjs'
import { next, checkHistory, brief, decisions } from '../core/loop.mjs'

export const POLICIES = {
  agent: params => ({
    proposer: () => 'solo',
    propose(view, engine) {
      if (!view.agents.length) return { commands: [create('engine', 'solo', 'chat')] }
      // The loop of a single agent: it produces, the engine checks without a model, and what the engine measured decides whether to repair, to accept or to stop.
      // Nothing is created: one agent, as many activations as the budget and the evidence allow.
      const decided = new Map()
      for (const task of view.tasks) {
        if (view.inFlight().some(a => a.task === task.id)) continue
        // The loop decides on what the engine's checks measured. A task that only a person can accept (no test given) is always in it; one that another way of
        // checking can accept (a review) is in it once the engine has run a check for it; a task checked by a command given by the person keeps its own path.
        const checked = checkHistory(engine.db, view.mission, task.id).some(c => !c.trivial)
        const own = (task.state === 'review' && !byTool(task) && (checked || task.requirements.verifiability === 'none')) || (task.state === 'ready' && task.revision > 1 && checked)
        const found = own ? next(engine.db, view.mission, task, view) : null
        if (found) decided.set(task.id, found)
      }
      if (decided.size) return { commands: [...decided].map(([task, f]) => ({ type: 'loop.decide', author: 'engine', payload: { task, revision: f.revision, decision: f.decision } })) }
      const agents = free(view, ['chat'])
      let calls = 0
      // What only the person can accept is not read by its author again: the engine's checks and the person validate. A task another way can accept keeps its review.
      const planned = assign(view, { workers: agents, reviewer: task => task.peerReview || task.requirements.verifiability === 'none' ? undefined : agents[0], params }).filter(a => a.kind || calls++ < 1)
      return { activations: planned.map(a => a.action === 'repair' ? { ...a, brief: briefFor(engine.db, view, a.task) } : a) }
    },
  }),

  subagents: delegation,

  squad: team,

  hive,
}

/** The brief of a repair: what the checks found so far, compactly, rebuilt from the journal (a resumed mission has the same). */
function briefFor(db, view, taskId) {
  const checks = checkHistory(db, view.mission, taskId).filter(c => !c.trivial)
  const last = decisions(db, view.mission, taskId).at(-1)
  if (!checks.length) return ''
  const limits = view.params?.loop ?? {}
  return brief(checks, { action: 'repair', kind: 'product', reason: '', certainty: 'established', repairs: checks.filter(c => !c.pass).length - 1, regressed: !!last?.regressed, changeApproach: !!last?.changeApproach, origin: checks.at(-1)?.origin ?? null, signature: checks.at(-1)?.signature ?? null }, limits)
}
