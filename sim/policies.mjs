// The four modes in the simulator. Delegation, team and hive have their own strategy; solo is one agent and needs
// nothing beyond the shared assignment. Differences between them do not rank the organisations.

import { route } from '../core/router.mjs'
import { hive } from '../strategies/hive/index.mjs'
import { team } from '../strategies/team/index.mjs'
import { delegation } from '../strategies/delegation/index.mjs'
import { assign, create, free } from '../strategies/assign.mjs'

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
