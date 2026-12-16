// Identities, and the simple Bayesian estimate of competence (the observations keep more than it uses).
import { RULES } from '../strategies/rules.mjs'
import { need, id } from './validate.mjs'

export const agentCommands = {
  'agent.create'({ state, payload }) {
    const name = id(payload.agent, 'agent')
    need(!['engine', 'user'].includes(name), 'agent: reserved name')
    need(!state.agent(name), `agent: already exists: ${name}`)
    need(RULES[state.mode].roles.includes(payload.role), `agent: no role "${payload.role}" in mode ${state.mode}`)
    return [{ type: 'agent.created', version: 1, payload: { agent: name, role: payload.role, parent: payload.parent ?? null } }]
  },
}

/** q = (a0 + successes) / (a0 + b0 + all), a0 = b0 = 2, for one agent with one model in one domain. */
export function competence(db, { agent, model, domain }) {
  const row = db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(ok), 0) AS s FROM observations WHERE agent = ? AND model = ? AND domain = ?').get(agent, model, domain)
  return (2 + Number(row?.s)) / (4 + Number(row?.n))
}
