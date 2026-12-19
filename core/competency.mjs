// Who may take a task, and how well suited (TEAM p.7, p.12). Three things are kept apart: what the post requires, what
// the profile declares, and what verified results show. A weak estimate lowers the score and raises the risk; it forbids
// only where the task says the competence is strict.

const PRIOR = 4
export const WEIGHTS = { fit: 0.6, experience: 0.2, load: 0.15, cost: 0.2, risk: 0.3 }
export const DEFAULT_LEVEL = 0.6

export const required = task => Object.keys(task.requirements?.competencies ?? {}).length ? task.requirements.competencies : { [task.domain]: DEFAULT_LEVEL }

// Only admissible observations enter an estimate (core/observations.mjs); the others stay on record.
const observed = (db, agent, domain) => db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(ok), 0) AS s FROM observations WHERE agent = ? AND domain = ? AND counted = 1').get(agent, domain)

/** q = (PRIOR·declared + successes) / (PRIOR + all), for this agent in this domain. */
export function level(db, agent, domain) {
  const row = observed(db, agent.id, domain)
  return (PRIOR * (agent.profile?.competencies?.[domain] ?? 0) + Number(row?.s)) / (PRIOR + Number(row?.n))
}

export const inScope = (writeSet, scope) => writeSet.every(p => scope.some(s => s === './' || p === s || (s.endsWith('/') && p.startsWith(s))))

const below = (db, agent, task, domains) => domains.filter(d => level(db, agent, d) < (required(task)[d] ?? DEFAULT_LEVEL) - 1e-9)
/** Every requirement reached, by the current estimate. */
export const meets = (db, agent, task) => !below(db, agent, task, Object.keys(required(task))).length

/** Why this member may not take this task, or null: only what is imposed, never an estimate on its own. */
export function ineligibility(db, agent, task) {
  if (agent.role !== 'member') return 'not a member'
  if (agent.state === 'archived') return 'archived'
  if (!inScope(task.writeSet, agent.profile?.mandate?.scope ?? [])) return 'mandate does not cover the files'
  const weak = below(db, agent, task, task.requirements?.strictCompetencies ?? [])
  return weak.length ? `strict competence not reached: ${weak.join(', ')}` : null
}

export function score(db, view, agent, task) {
  const needs = Object.entries(required(task))
  const fit = needs.reduce((sum, [d, r]) => sum + Math.min(1, level(db, agent, d) / (r || 1)), 0) / needs.length
  const experience = Math.min(1, Number(observed(db, agent.id, task.domain)?.n) / 5)
  const load = Math.min(1, view.tasks.filter(t => t.assignee === agent.id && !['done', 'failed', 'cancelled'].includes(t.state)).length / 3)
  const risk = (1 - fit) * (task.critical ? 1 : 0.5)
  return WEIGHTS.fit * fit + WEIGHTS.experience * experience - WEIGHTS.load * load - WEIGHTS.risk * risk
}

/** Transactive memory: who knows what, how loaded, on what evidence. */
export const directory = (db, view) => view.agents.filter(a => a.role === 'member').map(a => ({
  agent: a.id, position: a.profile?.position, state: a.state,
  required: a.profile?.requires ?? {},
  declared: a.profile?.competencies ?? {},
  observed: Object.fromEntries(db.prepare('SELECT domain, COUNT(*) AS n, SUM(ok) AS s FROM observations WHERE agent = ? AND counted = 1 GROUP BY domain').all(a.id).map(r => [String(r.domain), { n: Number(r.n), successes: Number(r.s) }])),
  estimate: Object.fromEntries(Object.keys(a.profile?.competencies ?? {}).map(d => [d, level(db, a, d)])),
  load: view.tasks.filter(t => t.assignee === a.id && !['done', 'failed', 'cancelled'].includes(t.state)).length,
  // what was seen and does not count, by reason: never hidden
  excluded: Object.fromEntries(db.prepare('SELECT excluded AS reason, COUNT(*) AS n FROM observations WHERE agent = ? AND counted = 0 GROUP BY excluded').all(a.id).map(r => [String(r.reason), Number(r.n)])),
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
