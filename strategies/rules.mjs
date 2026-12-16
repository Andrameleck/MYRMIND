// What each mode forbids. The engine applies these to every command: they do not depend on an instruction given to a
// model. The strategies themselves (who does what) come in later phases.

const engineOrUser = author => author === 'engine' || author === 'user'
const role = (state, id) => state.agent(id)?.role

export const RULES = {
  agent: {
    roles: ['chat'],
    check(command, state) {
      if (command.type === 'agent.create' && state.agents.length) return 'solo: a single decision unit'
      // One unit of decision: tools and scripts may run beside it, never a second model.
      if (command.type === 'activation.start' && ['cognitive', 'hybrid'].includes(command.payload.kind ?? 'cognitive') && state.modelCalls().length) return 'solo: one model call at a time'
      return null
    },
  },
  subagents: {
    roles: ['orchestrator', 'worker'],
    check(command, state) {
      const { type, author, payload } = command
      const parent = engineOrUser(author) || role(state, author) === 'orchestrator'
      if (type === 'agent.create') {
        if (!parent) return 'delegation: only the orchestrator recruits'
        if (payload.role === 'orchestrator' && state.agents.some(a => a.role === 'orchestrator')) return 'delegation: one orchestrator'
        if (payload.role === 'worker' && role(state, payload.parent) !== 'orchestrator') return 'delegation: a sub-agent is attached to the orchestrator'
      }
      if (type === 'task.propose' && !parent) return 'delegation: only the orchestrator creates tasks'
      if (type === 'task.verdict' && !parent) return 'delegation: the parent checks what is delivered'
      if (type === 'activation.start' && role(state, payload.agent) === 'worker' &&
          state.modelCalls().filter(a => role(state, a.agent) === 'worker').length >= 4) return 'delegation: four sub-agents at most'
      return null
    },
  },
  squad: {
    roles: ['orchestrator', 'member'],
    check(command, state) {
      const { type, author, payload } = command
      const orchestrator = engineOrUser(author) || role(state, author) === 'orchestrator'
      if (type === 'agent.create') {
        if (!orchestrator) return 'team: only the orchestrator recruits'
        if (payload.role === 'orchestrator' && state.agents.some(a => a.role === 'orchestrator')) return 'team: one orchestrator'
      }
      // A member works on what it was given; a script run by the engine needs no assignment.
      if (type === 'task.lease' && payload.agent !== 'engine' && state.task(payload.task)?.assignee !== payload.agent) return 'team: the task is not assigned to this agent'
      if (type === 'task.propose' && !orchestrator) return 'team: only the orchestrator changes the plan'
      return null
    },
  },
  hive: {
    roles: ['peer'],
    check(command) {
      if (command.type === 'agent.create' && !engineOrUser(command.author)) return 'hive: the engine sizes the population'
      return null
    },
  },
}

export const MODES = Object.keys(RULES)
