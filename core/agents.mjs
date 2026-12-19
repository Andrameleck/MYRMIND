// Identities, and the simple Bayesian estimate of competence (the observations keep more than it uses).
import { RULES } from '../strategies/rules.mjs'
import { need, id, int, text, list } from './validate.mjs'
import { path } from './tasks.mjs'

const organiser = (state, author) => need((state.mode === 'squad' || state.mode === 'subagents') && (author === 'user' || state.agent(author)?.role === 'orchestrator'), 'mandate: only the orchestrator organises')
const HOLDERS = ['member', 'worker']

export const agentCommands = {
  'agent.create'({ state, payload }) {
    const name = id(payload.agent, 'agent')
    need(!['engine', 'user'].includes(name), 'agent: reserved name')
    need(!state.agent(name), `agent: already exists: ${name}`)
    need(RULES[state.mode].roles.includes(payload.role), `agent: no role "${payload.role}" in mode ${state.mode}`)
    return [{ type: 'agent.created', version: 1, payload: { agent: name, role: payload.role, parent: payload.parent ?? null, profile: payload.profile ?? null } }]
  },

  /** Dormant: no call and no slot, the identity and its experience stay. */
  'agent.sleep'({ state, payload, author }) {
    need(author === 'engine' || author === payload.agent, 'agent: only the engine, or the agent itself, puts it to rest')
    const agent = state.agent(payload.agent)
    need(agent && agent.state !== 'dormant', 'agent: not awake')
    need(!state.inFlight().some(a => a.agent === agent.id) && !state.tasks.some(t => t.lease?.agent === agent.id), 'agent: still busy')
    return [{ type: 'agent.state', version: 1, payload: { agent: agent.id, state: 'dormant' } }]
  },

  'agent.wake'({ state, payload }) {
    need(state.agent(payload.agent)?.state === 'dormant', 'agent: not dormant')
    return [{ type: 'agent.state', version: 1, payload: { agent: payload.agent, state: 'available' } }]
  },

  /** A new version of a mandate or post; the history stays in the journal. */
  'mandate.set'({ state, payload, author }) {
    organiser(state, author)
    const agent = state.agent(payload.agent)
    need(agent && HOLDERS.includes(agent.role), 'mandate: only a member or a sub-agent has one')
    const scope = list(payload.scope, 'scope').map(path)
    const version = (agent.profile?.mandate?.version ?? 0) + 1
    // A sub-agent's mandate is for one task: what it may touch, from which revision, how many tries, who it may talk to.
    let bounded = {}
    if (agent.role === 'worker') {
      const task = state.task(payload.task)
      need(task, 'mandate: a sub-agent is mandated for a task')
      bounded = { task: task.id, objective: task.title, capabilities: task.requirements.capabilities, baseRevision: task.revision,
        wikiSnapshot: state.batches.find(b => b.state === 'open' && b.tasks.includes(task.id))?.id ?? null,
        maxAttempts: int(payload.maxAttempts ?? 2, 'maxAttempts', 1), communication: 'parent_only', sessions: state.params.sessions ?? 'stateless',
        avoid: list(payload.avoid, 'avoid') }
    }
    return [{ type: 'agent.profiled', version, payload: { agent: agent.id, profile: { ...agent.profile, mandate: { ...agent.profile?.mandate, ...bounded, scope, version }, ...(payload.model ? { model: text(payload.model, 'model') } : {}) } } }]
  },

  'agent.archive'({ state, payload, author }) {
    organiser(state, author)
    const agent = state.agent(payload.agent)
    need(agent && HOLDERS.includes(agent.role) && agent.state !== 'archived', 'agent: nothing to archive')
    need(!state.inFlight().some(a => a.agent === agent.id) && !state.tasks.some(t => t.lease?.agent === agent.id), 'agent: still busy')
    return [{ type: 'agent.state', version: 1, payload: { agent: agent.id, state: 'archived' } }]
  },

  /** What a peer decided to do next, kept in the journal: valid for one evaluation and until its next call. */
  'intent.choose'({ state, payload, author }) {
    need(state.mode === 'hive' && state.agent(author)?.role === 'peer', 'intent: a peer of the hive decides for itself')
    const key = text(payload.key, 'key')
    // A choice holds until the agent's next call; a rest holds until something else has ended.
    return [{ type: 'intent.chosen', version: 1, payload: { agent: author, key, after: state.activations.filter(a => a.agent === author).length,
      finished: state.activations.filter(a => !['running', 'unknown'].includes(a.state)).length } }]
  },

  /** A directive of a model that was not carried out, and why: the journal says what was asked and what was refused. */
  'directive.refuse'({ payload }) {
    return [{ type: 'directive.refused', version: 1, payload: { activation: text(payload.activation, 'activation'), directive: payload.directive ?? null, why: text(payload.why, 'why') } }]
  },

  'population.evaluate'({ payload }) {
    return [{ type: 'population.evaluated', version: 1, payload: { epoch: text(payload.epoch, 'epoch'), target: int(payload.target, 'target', 0), above: int(payload.above, 'above', 0), below: int(payload.below, 'below', 0) } }]
  },
}

/** q = (a0 + successes) / (a0 + b0 + all), a0 = b0 = 2, for one agent with one model in one domain. */
export function competence(db, { agent, model, domain }) {
  const row = db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(ok), 0) AS s FROM observations WHERE agent = ? AND model = ? AND domain = ? AND counted = 1').get(agent, model, domain)
  return (2 + Number(row?.s)) / (4 + Number(row?.n))
}
