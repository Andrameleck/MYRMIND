// The four modes. Delegation, team and hive have their own strategy; solo is one agent and needs nothing beyond the
// shared assignment. The same code runs in the simulator and on real accesses.
import { hive } from './hive/index.mjs'
import { team } from './team/index.mjs'
import { delegation } from './delegation/index.mjs'
import { assign, create, free } from './assign.mjs'

export const POLICIES = {
  agent: params => ({
    proposer: () => 'solo',
    propose(view) {
      if (!view.agents.length) return { commands: [create('engine', 'solo', 'chat')] }
      const agents = free(view, ['chat'])
      // Solo recruits no one: a task that needs a review by another agent stays in review.
      let calls = 0
      return { activations: assign(view, { workers: agents, reviewer: task => task.peerReview ? undefined : agents[0], params }).filter(a => a.kind || calls++ < 1) }
    },
  }),

  subagents: delegation,

  squad: team,

  hive,
}
