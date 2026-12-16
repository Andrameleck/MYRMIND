// Who is eligible and how well suited (TEAM p.7, p.12). Declared competence is only a prior: verified results move it.
// Eligibility is a hard rule the engine applies; the score is advice the orchestrator may follow.

const PRIOR = 4
export const WEIGHTS = { fit: 0.6, experience: 0.2, load: 0.15, cost: 0.2, risk: 0.3 }
export const DEFAULT_LEVEL = 0.6

export const required = task => Object.keys(task.requirements?.competencies ?? {}).length ? task.requirements.competencies : { [task.domain]: DEFAULT_LEVEL }

const observed = (db, agent, domain) => db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(ok), 0) AS s FROM observations WHERE agent = ? AND domain = ?').get(agent, domain)

/** q = (PRIOR·declared + successes) / (PRIOR + all), for this agent in this domain. */
export function level(db, agent, domain) {
  const row = observed(db, agent.id, domain)
  return (PRIOR * (agent.profile?.competencies?.[domain] ?? 0) + Number(row?.s)) / (PRIOR + Number(row?.n))
}

export const inScope = (writeSet, scope) => writeSet.every(p => scope.some(s => p === s || (s.endsWith('/') && p.startsWith(s))))

/** Why this member may not take this task, or null. */
export function ineligibility(db, agent, task) {
  if (agent.role !== 'member') return 'not a member'
  if (agent.state === 'archived') return 'archived'
  if (!inScope(task.writeSet, agent.profile?.mandate?.scope ?? [])) return 'mandate does not cover the files'
  const weak = Object.entries(required(task)).filter(([d, r]) => level(db, agent, d) < r - 1e-9).map(([d]) => d)
  return weak.length ? `competence too low: ${weak.join(', ')}` : null
}

export function score(db, view, agent, task) {
  const needs = Object.entries(required(task))
  const fit = needs.reduce((sum, [d, r]) => sum + Math.min(1, level(db, agent, d) / (r || 1)), 0) / needs.length
  const experience = Math.min(1, Number(observed(db, agent.id, task.domain)?.n) / 5)
  const load = Math.min(1, view.tasks.filter(t => t.assignee === agent.id && !['done', 'failed', 'cancelled'].includes(t.state)).length / 3)
  const risk = task.critical ? 1 - fit : 0
  return WEIGHTS.fit * fit + WEIGHTS.experience * experience - WEIGHTS.load * load - WEIGHTS.risk * risk
}

/** Transactive memory: who knows what, how loaded, on what evidence. */
export const directory = (db, view) => view.agents.filter(a => a.role === 'member').map(a => ({
  agent: a.id, position: a.profile?.position, state: a.state,
  levels: Object.fromEntries(Object.keys(a.profile?.competencies ?? {}).map(d => [d, level(db, a, d)])),
  load: view.tasks.filter(t => t.assignee === a.id && !['done', 'failed', 'cancelled'].includes(t.state)).length,
}))

/** Share of the requirements the team covers, and how much two vectors overlap. */
export function coverage(db, members, needs) {
  const entries = Object.entries(needs).filter(([, r]) => r > 0)
  return entries.reduce((sum, [d, r]) => sum + Math.min(1, Math.max(0, ...members.map(m => level(db, m, d))) / r), 0) / (entries.length || 1)
}
export function overlapIndex(a, b) {
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])]
  const max = keys.reduce((s, k) => s + Math.max(a[k] ?? 0, b[k] ?? 0), 0)
  return max ? keys.reduce((s, k) => s + Math.min(a[k] ?? 0, b[k] ?? 0), 0) / max : null
}
