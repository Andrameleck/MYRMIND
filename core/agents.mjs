// Identities, and the simple Bayesian estimate of competence (the observations keep more than it uses).
import { RULES } from '../strategies/rules.mjs'
import { need, id, int, text, list } from './validate.mjs'
import { path } from './tasks.mjs'

const organiser = (state, author) => need(state.mode === 'squad' && (author === 'user' || state.agent(author)?.role === 'orchestrator'), 'team: only the orchestrator organises')

export const agentCommands = {
  'agent.create'({ state, payload }) {
    const name = id(payload.agent, 'agent')
    need(!['engine', 'user'].includes(name), 'agent: reserved name')
    need(!state.agent(name), `agent: already exists: ${name}`)
    need(RULES[state.mode].roles.includes(payload.role), `agent: no role "${payload.role}" in mode ${state.mode}`)
    return [{ type: 'agent.created', version: 1, payload: { agent: name, role: payload.role, parent: payload.parent ?? null, profile: payload.profile ?? null } }]
  },

  /** Dormant: no call and no slot, the identity and its experience stay. */
  'agent.sleep'({ state, payload }) {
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
    need(agent?.role === 'member', 'mandate: only a member has one')
    const scope = list(payload.scope, 'scope').map(path)
    const version = (agent.profile?.mandate?.version ?? 0) + 1
    return [{ type: 'agent.profiled', version, payload: { agent: agent.id, profile: { ...agent.profile, mandate: { ...agent.profile?.mandate, scope, version }, ...(payload.model ? { model: text(payload.model, 'model') } : {}) } } }]
  },

  'agent.archive'({ state, payload, author }) {
    organiser(state, author)
    const agent = state.agent(payload.agent)
    need(agent && agent.role === 'member' && agent.state !== 'archived', 'agent: nothing to archive')
    need(!state.inFlight().some(a => a.agent === agent.id) && !state.tasks.some(t => t.lease?.agent === agent.id), 'agent: still busy')
    return [{ type: 'agent.state', version: 1, payload: { agent: agent.id, state: 'archived' } }]
  },

  'population.evaluate'({ payload }) {
    return [{ type: 'population.evaluated', version: 1, payload: { epoch: text(payload.epoch, 'epoch'), target: int(payload.target, 'target', 0), above: int(payload.above, 'above', 0), below: int(payload.below, 'below', 0) } }]
  },
}

/** q = (a0 + successes) / (a0 + b0 + all), a0 = b0 = 2, for one agent with one model in one domain. */
export function competence(db, { agent, model, domain }) {
  const row = db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(ok), 0) AS s FROM observations WHERE agent = ? AND model = ? AND domain = ?').get(agent, model, domain)
  return (2 + Number(row?.s)) / (4 + Number(row?.n))
}
